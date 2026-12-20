import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Browser } from "playwright";
import { isAccessDeniedBlocked, isIncapsulaBlocked } from "../nv-sos/pipeline";
import { atomicFinancialWrite } from "./source-cache";
import { maxFormBytes, parseDirectFiling } from "./direct-filing-parser";
import {
  sosReportKey, validDirectAttempt, validDirectReport, validSosReportUrl, type DirectAttempt,
  type DirectFilingChecks, type DirectProfile, type DirectReport,
} from "./direct-filings";

type Received = { status: number; bytes: Buffer };
type Target = { profile: DirectProfile; url: string; report?: DirectReport; lastAttempt: string };
type Saved = { entityType: string; entityId: string; report: DirectReport };
type State = { reports: Saved[]; pendingReview?: DirectAttempt[]; attempts: Record<string, string>; blockedUntil: string | null };
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const day = (time: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(time);
const limit = 12;

async function loadState(file: string): Promise<State> {
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    if (data.version === 1 && Array.isArray(data.state.reports) && data.state.attempts &&
        data.digest === digest(JSON.stringify(data.state))) return data.state;
  } catch { /* A missing worker cache is normal on the first run. */ }
  return { reports: [], attempts: {}, blockedUntil: null };
}

// Only an exact content digest, URL and extraction timestamp can establish a
// historical document. The latest failed retrieval log must not date old bytes.
export async function archivedDirectReports(root: string, years: Set<number>) {
  const reports: DirectReport[] = [];
  const file = path.join(root, "data/generated/nv-sos-extracted-documents.json");
  let rows;
  try { rows = JSON.parse(await readFile(file, "utf8")); } catch { return reports; }
  if (!Array.isArray(rows)) return reports;
  for (const row of rows) {
    if (!validSosReportUrl(row?.source_url) || !years.has(Number(row.title?.slice(0,4))) ||
        !/^20\d\d Contributions & Expenses Report #/.test(row.title) ||
        !/^data\/raw\/nv-sos\/html\/[a-z0-9.-]+\.html$/i.test(row.cached_path) ||
        !/^[a-f0-9]{64}$/.test(row.sha256) || typeof row.extracted_at !== "string") continue;
    try {
      const file = path.join(root, row.cached_path);
      if ((await stat(file)).size > maxFormBytes) continue;
      const bytes = await readFile(file);
      if (digest(bytes) !== row.sha256) continue;
      const parsed = parseDirectFiling(bytes, row.source_url, { extractedAt: row.extracted_at });
      if (parsed) reports.push(parsed);
    } catch { /* Missing originals remain unverified. */ }
  }
  return reports;
}

async function readInBrowser(browser: Browser, url: string): Promise<Received> {
  if (!validSosReportUrl(url)) throw new Error("Invalid report URL");
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await context.route("**/*", route => {
      const req = route.request();
      const target = new URL(req.url());
      if (target.origin !== "https://www.nvsos.gov" || req.method() !== "GET" ||
          (req.isNavigationRequest() && req.url() !== url)) return route.abort();
      return route.continue();
    });
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
    if (!response || response.url() !== url || response.request().redirectedFrom()) throw new Error("Unexpected document route");
    if (response.status() !== 200) return { status: response.status(), bytes: Buffer.alloc(0) };
    if (Number(response.headers()["content-length"]) > maxFormBytes) throw new Error("Document too large");
    const bytes = await response.body();
    if (bytes.length > maxFormBytes) throw new Error("Document too large");
    return { status: response.status(), bytes };
  } finally { await context.close(); }
}

function refused(response: Received) {
  const start = response.bytes.subarray(0, 32_768).toString("utf8");
  return [401, 403, 407, 429, 451].includes(response.status) ||
    isAccessDeniedBlocked(start) || isIncapsulaBlocked(start) ||
    /captcha|verify (?:that )?you are human|attention required|challenge-platform|checking your browser/i.test(start);
}

function sameReport(a: DirectReport, b: DirectReport) {
  return a.candidate === b.candidate && a.office === b.office && a.filedOn === b.filedOn &&
    a.periodStart === b.periodStart && a.periodEnd === b.periodEnd && a.amended === b.amended &&
    a.raisedCents === b.raisedCents && a.spentCents === b.spentCents;
}

export async function collectDirectFilings(profiles: DirectProfile[], options: {
  root: string; allowNetwork: boolean; previous?: DirectProfile[];
  read?: (url: string) => Promise<Received>; now?: () => Date;
}): Promise<DirectFilingChecks> {
  const now = options.now ?? (() => new Date());
  const file = path.join(options.root, "data/raw/nevada-financials/nv-sos-verified.json");
  const saved = await loadState(file);
  // Previously observed government forms can veto an unexplained change.
  // They never supply a hash, a retrieval date, or a new direct report.
  type Observation = { sourceUrl: string; candidate: string; office: string; filedOn: string;
    quarter: number; amended: boolean; linesCents: number[] };
  const observations = new Map<string, Observation>();
  const seed = path.join(options.root, "data/seed/nevada-sos-observations-2026.json");
  const priorForms = await readFile(seed, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (priorForms) for (const form of JSON.parse(priorForms).reports as Observation[]) {
    const key = sosReportKey(form.sourceUrl);
    if (key) observations.set(key, form);
  }
  const archived = await archivedDirectReports(options.root, new Set(profiles.map(p => p.electionYear)));
  const targets = new Map<string, Target>();
  const duplicateKeys = new Set<string>();
  const add = (profile: DirectProfile, url: string, report?: DirectReport) => {
    const key = sosReportKey(url);
    if (!key || duplicateKeys.has(key)) return;
    const old = targets.get(key);
    if (old && old.profile !== profile) {
      // Candidate and incumbent directories often represent the exact same
      // legislative race. Attribute its form once to the matching candidate.
      const seat = (p: DirectProfile) => /^(?:State|Nevada) (Assembly|Senate),? District (\d{1,2})$/.exec(p.office)?.slice(1).join("/");
      if (old.profile.entityType !== profile.entityType && profile.jurisdiction === "Nevada" &&
          old.profile.jurisdiction === "Nevada" && old.profile.name === profile.name &&
          old.profile.electionYear === profile.electionYear && seat(profile) && seat(profile) === seat(old.profile)) {
        if (profile.entityType === "candidate") old.profile = profile;
        if (report && validDirectReport(report, old.profile) &&
            (!old.report || (report.retrievedAt ?? "") > (old.report.retrievedAt ?? "")))
          old.report = { ...report, status: report.status === "review" ? "review" : report.retrievedAt ? "retained" : "archived" };
        return;
      }
      duplicateKeys.add(key);
      targets.delete(key);
      return;
    }
    const target = old ?? { profile, url, lastAttempt: saved.attempts[key] ?? "" };
    if (report && validDirectReport(report, profile) &&
        (!target.report || (report.retrievedAt ?? "") > (target.report.retrievedAt ?? ""))) {
      target.report = { ...report, status: report.status === "review" ? "review" : report.retrievedAt ? "retained" : "archived" };
    }
    targets.set(key, target);
  };

  for (const profile of profiles) {
    const finance = profile.campaignFinance;
    finance.directReports = [];
    for (const r of finance.officialReports ?? []) add(profile, r.sourceUrl);
    for (const r of finance.officialReportLeads ?? []) add(profile, r.sourceUrl);
    const previous = options.previous?.find(p => p.entityType === profile.entityType && p.entityId === profile.entityId);
    const matching = saved.reports.filter(r => r.entityType === profile.entityType && r.entityId === profile.entityId).map(r => r.report);
    for (const r of [...matching, ...(previous?.campaignFinance.directReports ?? []), ...archived]) {
      if (validDirectReport(r, profile)) add(profile, r.sourceUrl, r);
    }
  }

  // Rotate oldest checks first. Unchecked profiles with no other totals take
  // priority. Never query the same document twice or concurrently.
  const queue = [...targets.values()].sort((a,b) => a.lastAttempt.localeCompare(b.lastAttempt) ||
    Number(!!a.profile.campaignFinance.snapshot) - Number(!!b.profile.campaignFinance.snapshot) ||
    Number(!!a.report) - Number(!!b.report) || a.url.localeCompare(b.url));
  const attempts: DirectAttempt[] = [];
  const latest = Object.create(null) as Record<string, string>;
  for (const [key, target] of targets) if (target.lastAttempt) latest[key] = target.lastAttempt;
  let blockedUntil = saved.blockedUntil && Date.parse(saved.blockedUntil) > now().getTime() ? saved.blockedUntil : null;
  let browser: Browser | undefined;
  const pending = new Map<string, DirectAttempt>();
  for (const prior of saved.pendingReview ?? []) {
    const key = sosReportKey(prior.sourceUrl);
    if (key && validDirectAttempt(prior) && prior.outcome === "needs_review") pending.set(key, prior);
  }
  const today = day(now());
  const budget = Math.max(0, limit - Object.values(saved.attempts).filter(t => day(new Date(t)) === today).length);
  const started = Date.now();
  try {
    if (options.allowNetwork && !blockedUntil) for (const target of queue.slice(0, budget)) {
      if (Date.now() - started > 90_000) break;
      if (target.lastAttempt && day(new Date(target.lastAttempt)) === day(now())) continue;
      const { profile, url } = target;
      const key = sosReportKey(url)!;
      const attempt: DirectAttempt = { sourceUrl: url, attemptedAt: now().toISOString(),
        outcome: "unavailable", reason: "retrieval_failed", sha256: null };
      attempts.push(attempt);
      latest[key] = attempt.attemptedAt;
      try {
        if (!options.read && !browser) browser = await (await import("playwright")).chromium.launch({ headless: true, timeout: 15_000 });
        const response = options.read ? await options.read(url) : await readInBrowser(browser!, url);
        if (refused(response)) {
          // Do not probe again on another job or after a checkpoint restore.
          blockedUntil = new Date(now().getTime() + 23 * 60 * 60 * 1000).toISOString();
          attempt.outcome = "blocked";
          attempt.reason = "access_denied";
          break;
        }
        if (response.status !== 200) {
          if (response.status >= 500) break;
          continue;
        }
        const report = parseDirectFiling(response.bytes, url, { retrievedAt: now().toISOString() });
        if (!report) {
          attempt.reason = "unexpected_document";
          // A 200 interstitial is not evidence. Stop even if its provider
          // changed the challenge template beyond the known signatures.
          if (!response.bytes.includes("_mobjReportSummary_tdCandidateNameCell")) break;
          attempt.outcome = "needs_review";
          if (target.report) target.report.status = "review";
          continue;
        }
        attempt.sha256 = report.sha256;
        const lead = profile.campaignFinance.officialReportLeads?.find(r => sosReportKey(r.sourceUrl) === key);
        const observed = observations.get(key);
        const changed = (target.report && !sameReport(report, target.report)) || (observed &&
          (observed.candidate !== report.candidate || observed.office !== report.office ||
           observed.amended !== report.amended || observed.filedOn !== report.filedOn ||
           !report.reportingPeriod.endsWith("2026 (Report " + observed.quarter + ")") ||
           observed.linesCents[7] !== report.raisedCents || observed.linesCents[11] !== report.spentCents));
        if (changed || !validDirectReport(report, profile) || (lead && (
          lead.listedFiledOn !== report.filedOn || !report.reportingPeriod.endsWith("(" + lead.listedReport.replace(" (Amended)", "") + ")") ||
          lead.listedReport.includes("(Amended)") !== report.amended))) {
          attempt.outcome = "needs_review";
          attempt.reason = changed ? "changed_totals" : "identity_or_period";
          if (target.report) target.report.status = "review";
          continue;
        }
        target.report = report;
        attempt.outcome = "verified";
        attempt.reason = null;
      } catch {
        // Never copy browser errors, HTML, cookies or a challenge URL into a
        // public artifact. A transport error also stops the bounded sweep.
        break;
      }
    }
  } finally { await browser?.close().catch(() => {}); }

  const retained: Saved[] = [];
  for (const { profile, report } of queue) if (report) profile.campaignFinance.directReports!.push(report);
  for (const profile of profiles) for (const report of profile.campaignFinance.directReports!) {
    const peers = profile.campaignFinance.directReports!.filter(r => r.periodStart === report.periodStart);
    if (peers.length > 1) {
      report.status = "review";
      const attempt = attempts.find(row => sosReportKey(row.sourceUrl) === sosReportKey(report.sourceUrl));
      if (attempt?.outcome === "verified") {
        attempt.outcome = "needs_review";
        attempt.reason = "ambiguous_version";
      }
    }
    retained.push({ entityType: profile.entityType, entityId: profile.entityId, report });
  }
  for (const attempt of attempts) {
    const key = sosReportKey(attempt.sourceUrl)!;
    if (attempt.outcome === "needs_review") pending.set(key, attempt);
    if (attempt.outcome === "verified") pending.delete(key);
  }
  const pendingReview = [...pending.values()];
  if (options.allowNetwork && profiles.length > 0) {
    const state: State = { reports: retained, attempts: latest, blockedUntil, pendingReview };
    await atomicFinancialWrite(file, JSON.stringify({ version: 1, state, digest: digest(JSON.stringify(state)) }));
  }
  const count = (status: DirectReport["status"]) => retained.filter(row => row.report.status === status).length;
  return {
    eligible: queue.length, attempted: attempts.length, verified: count("verified"),
    retained: count("retained"), archived: count("archived"),
    needsReview: duplicateKeys.size + count("review") + pendingReview.filter(a =>
      targets.get(sosReportKey(a.sourceUrl)!)?.report?.status !== "review").length,
    unavailable: attempts.filter(a => a.outcome === "blocked" || a.outcome === "unavailable").length,
    deferred: queue.length - attempts.length, blocked: Boolean(blockedUntil), blockedUntil, attempts, pendingReview,
  };
}

// A restored release is a recovery path only when the audit binds the exact
// bytes. A new checkout, mtime or pipeline run cannot date a saved observation.
export async function previousDirectProfiles(root: string): Promise<DirectProfile[]> {
  try {
    const directory = path.join(root, "data/generated");
    const [raw, metadata] = await Promise.all([
      readFile(path.join(directory, "nevada-financial-coverage.json")),
      readFile(path.join(directory, "nevada-financial-coverage-audit.json"), "utf8"),
    ]);
    const audit = JSON.parse(metadata);
    if (audit.strictPassed !== true || digest(raw) !== audit.coverageSha256) return [];
    const previous = JSON.parse(raw.toString("utf8"));
    return Array.isArray(previous.records) ? previous.records : [];
  } catch { return []; }
}
