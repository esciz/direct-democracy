import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Browser } from "playwright";
import archiveSeed from "../../data/seed/nevada-sos-archived-2026.json";
import standaloneSeed from "../../data/seed/nevada-sos-standalone-2026.json";
import { isAccessDeniedBlocked, isIncapsulaBlocked, isNevadaSosNotFoundPage } from "../nv-sos/pipeline";
import { atomicFinancialWrite } from "./source-cache";
import { hasCandidateHeader, maxFormBytes, parseDirectFiling } from "./direct-filing-parser";
import {
  directFilingAudit, sosReportKey, standaloneOwner, standaloneProfiles, validDirectAttempt, validDirectReport, validSosReportUrl, type DirectAttempt,
  type DirectFilingChecks, type DirectProfile, type DirectReport,
} from "./direct-filings";

type Received = { status: number; bytes: Buffer; unexpectedNavigation?: boolean };
type Target = { profile: DirectProfile; url: string; report?: DirectReport; lastAttempt: string };
type Saved = { entityType: string; entityId: string; report: DirectReport };
type State = { reports: Saved[]; pendingReview?: DirectAttempt[]; attempts: Record<string, string>; blockedUntil: string | null };
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const day = (time: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(time);
const limit = 12;
const cooldownMs = 23 * 60 * 60 * 1000;
const sweepMs = 90_000;
const pageMs = 15_000;
const validTime = (value: unknown): value is string => typeof value === "string" &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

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

export async function readInBrowser(browser: Pick<Browser, "newContext">, url: string, timeout: number): Promise<Received> {
  if (!validSosReportUrl(url)) throw new Error("Invalid report URL");
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
  // The HTML itself is the evidence. Do not wait for JavaScript, analytics or
  // other assets, or allow a page to trigger a second document navigation.
  const deadline = setTimeout(() => { void context.close().catch(() => {}); }, timeout);
  let navigated = false;
  try {
    const page = await context.newPage();
    await context.route("**/*", route => {
      const req = route.request();
      const target = new URL(req.url());
      if (target.origin !== "https://www.nvsos.gov" || req.method() !== "GET" ||
          (req.isNavigationRequest() && (navigated || req.url() !== url))) return route.abort();
      if (req.isNavigationRequest()) navigated = true;
      return route.continue();
    });
    const response = await page.goto(url, { waitUntil: "commit", timeout });
    if (!response) throw new Error("No document response");
    if (response.url() !== url || response.request().redirectedFrom()) {
      return { status: response.status(), bytes: Buffer.alloc(0), unexpectedNavigation: true };
    }
    if ([401, 403, 407, 429, 451].includes(response.status()))
      return { status: response.status(), bytes: Buffer.alloc(0) };
    if (Number(response.headers()["content-length"]) > maxFormBytes) throw new Error("Document too large");
    const bytes = await response.body();
    if (bytes.length > maxFormBytes) throw new Error("Document too large");
    return { status: response.status(), bytes };
  } finally {
    clearTimeout(deadline);
    await context.close().catch(() => {});
  }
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

// Require an actual seed in the worker and an eligible seat in the current
// inventory. A link can never authorize creating or joining a personal profile.
async function standaloneQueue(root: string, profiles: DirectProfile[]) {
  const seats = new Set(profiles.flatMap(p => {
    if (p.jurisdiction !== "Nevada" || p.electionYear !== standaloneSeed.year ||
        (p.entityType !== "candidate" && p.entityType !== "official")) return [];
    const seat = /^(?:State|Nevada) (Assembly|Senate),? District (\d{1,2})$/.exec(p.office);
    return seat ? ["State " + seat[1] + ", District " + seat[2]] : [p.office];
  }));
  const eligible = standaloneProfiles().filter(p => seats.has(p.office));
  const enabled = new Set<string>();
  for (const [file, seed] of [["standalone", standaloneSeed], ["archived", archiveSeed]] as const) {
    if (!seed.reports.some(r => seats.has(r.office))) continue;
    try {
      const source = path.join(root, "data/seed/nevada-sos-" + file + "-2026.json");
      if (!isDeepStrictEqual(JSON.parse(await readFile(source, "utf8")), seed))
        throw new Error("Unexpected standalone source declarations");
      for (const r of seed.reports) enabled.add(sosReportKey(r.sourceUrl)!);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return eligible.filter(p => p.forms.every(r => enabled.has(sosReportKey(r.sourceUrl)!)));
}

export async function collectDirectFilings(profiles: DirectProfile[], options: {
  root: string; allowNetwork: boolean;
  read?: (url: string) => Promise<Received>; now?: () => Date;
}): Promise<DirectFilingChecks> {
  const now = options.now ?? (() => new Date());
  const file = path.join(options.root, "data/raw/nevada-financials/nv-sos-verified.json");
  const [saved, release] = await Promise.all([loadState(file), previousDirectCoverage(options.root)]);
  const history = release.directFilingChecks;
  // A release-only restore (or a corrupt/missing worker checkpoint) must still
  // honor the original denial deadline and spend each daily request only once.
  const previousAttempts = Object.create(null) as Record<string, string>;
  for (const [key, time] of Object.entries(saved.attempts)) if (validTime(time)) previousAttempts[key] = time;
  for (const attempt of history?.attempts ?? []) {
    const key = sosReportKey(attempt.sourceUrl)!;
    if (attempt.attemptedAt > (previousAttempts[key] ?? "")) previousAttempts[key] = attempt.attemptedAt;
  }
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
  const independent = await standaloneQueue(options.root, profiles);
  const active = [...profiles, ...independent];
  const separate = [...standaloneSeed.reports, ...archiveSeed.reports];
  for (const p of independent) for (const r of p.forms) {
    const key = sosReportKey(r.sourceUrl)!;
    const observation = separate.find(row => sosReportKey(row.sourceUrl) === key)!;
    if (observations.has(key)) throw new Error("Conflicting direct filing assignments");
    observations.set(key, observation);
  }
  const archived = await archivedDirectReports(options.root, new Set(profiles.map(p => p.electionYear)));
  const targets = new Map<string, Target>();
  const duplicateKeys = new Set<string>();
  // A seed is a comparison target, never evidence by itself. Require the
  // digest-bound original before accepting even a restored archive projection.
  // A second version for the same printed race and period also needs review.
  for (const pin of archiveSeed.reports) {
    const key = sosReportKey(pin.sourceUrl)!;
    const owner = independent.find(p => p.entityId === standaloneOwner(pin.sourceUrl));
    if (!owner) continue;
    const expected = owner.forms.find(f => sosReportKey(f.sourceUrl) === key)!;
    const peers = archived.filter(r => sosReportKey(r.sourceUrl) === key ||
      (r.candidate === expected.candidate && r.office === expected.office && r.periodStart === expected.periodStart));
    if (peers.length !== 1 || !validDirectReport(peers[0], owner)) {
      duplicateKeys.add(key);
      for (const peer of peers) duplicateKeys.add(sosReportKey(peer.sourceUrl)!);
    }
  }
  const add = (profile: DirectProfile, url: string, report?: DirectReport) => {
    const key = sosReportKey(url);
    if (!key || duplicateKeys.has(key)) return;
    const owner = standaloneOwner(url);
    if (owner && (profile.entityType !== "standalone" || profile.entityId !== owner)) return;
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
    const target = old ?? { profile, url, lastAttempt: previousAttempts[key] ?? "" };
    if (report && validDirectReport(report, profile) &&
        (!target.report || (report.retrievedAt ?? "") > (target.report.retrievedAt ?? ""))) {
      target.report = { ...report, status: report.status === "review" ? "review" : report.retrievedAt ? "retained" : "archived" };
    }
    targets.set(key, target);
  };

  for (const owner of independent) for (const form of owner.forms) add(owner, form.sourceUrl);
  for (const profile of active) {
    const finance = profile.campaignFinance;
    finance.directReports = [];
    for (const r of finance.officialReports ?? []) add(profile, r.sourceUrl);
    for (const r of finance.officialReportLeads ?? []) add(profile, r.sourceUrl);
    const previous = release.records.find(p => p.entityType === profile.entityType && p.entityId === profile.entityId);
    const matching = saved.reports.filter(r => r.entityType === profile.entityType && r.entityId === profile.entityId).map(r => r.report);
    const older = profile.entityType === "standalone" ? history?.standalone : previous?.campaignFinance.directReports;
    for (const r of [...matching, ...(older ?? []), ...archived]) {
      if (validDirectReport(r, profile)) add(profile, r.sourceUrl, r);
    }
  }

  // Preserve oldest-first rotation. Among equally old records, try gaps in
  // the reviewed set before rechecking known totals. Never spend extra requests.
  const queue = [...targets.values()].sort((a,b) => a.lastAttempt.localeCompare(b.lastAttempt) ||
    Number(observations.has(sosReportKey(a.url)!)) - Number(observations.has(sosReportKey(b.url)!)) ||
    Number(!!a.profile.campaignFinance.snapshot) - Number(!!b.profile.campaignFinance.snapshot) ||
    Number(!!a.report) - Number(!!b.report) || a.url.localeCompare(b.url));
  const attempts: DirectAttempt[] = [];
  const today = day(now());
  const latest = Object.create(null) as Record<string, string>;
  let usedToday = 0;
  for (const [key, time] of Object.entries(previousAttempts)) {
    const used = day(new Date(time)) === today;
    // A directory outage must not refund today's budget by dropping a URL.
    if (used) usedToday++;
    if (used || targets.has(key)) latest[key] = time;
  }
  let blockedUntil = [saved.blockedUntil, history?.blockedUntil].filter(validTime)
    .filter(time => Date.parse(time) > now().getTime()).sort().at(-1) ?? null;
  let browser: Browser | undefined;
  const pending = new Map<string, DirectAttempt>();
  for (const prior of saved.pendingReview ?? []) {
    const key = sosReportKey(prior.sourceUrl);
    if (key && validDirectAttempt(prior) && prior.outcome === "needs_review") pending.set(key, prior);
  }
  for (const prior of history?.pendingReview ?? []) {
    const key = sosReportKey(prior.sourceUrl)!;
    if (!pending.has(key) && (saved.attempts[key] ?? "") <= prior.attemptedAt) pending.set(key, prior);
  }
  const budget = Math.max(0, limit - usedToday);
  const started = Date.now();
  try {
    if (options.allowNetwork && !blockedUntil) for (const target of queue.slice(0, budget)) {
      if (Date.now() - started >= sweepMs || day(now()) !== today) break;
      if (target.lastAttempt && day(new Date(target.lastAttempt)) === day(now())) continue;
      const { profile, url } = target;
      const key = sosReportKey(url)!;
      const attempt: DirectAttempt = { sourceUrl: url, attemptedAt: now().toISOString(),
        outcome: "unavailable", reason: "retrieval_failed", sha256: null };
      attempts.push(attempt);
      latest[key] = attempt.attemptedAt;
      try {
        if (!options.read && !browser) browser = await (await import("playwright")).chromium.launch({ headless: true, timeout: pageMs });
        const remaining = Math.min(pageMs, Math.max(1, started + sweepMs - Date.now()));
        const response = options.read ? await options.read(url) : await readInBrowser(browser!, url, remaining);
        const denial = refused(response);
        const prefix = response.bytes.subarray(0, 32_768).toString("utf8");
        // Never let an unrecognized 200 interstitial erase previous reports or
        // lead to more requests to the same origin in another job.
        const missing = isNevadaSosNotFoundPage(prefix);
        const interstitial = response.unexpectedNavigation || (response.status === 200 && !missing &&
          !hasCandidateHeader(response.bytes));
        if (denial || interstitial) {
          blockedUntil = new Date(now().getTime() + cooldownMs).toISOString();
          attempt.outcome = "blocked";
          attempt.reason = denial ? "access_denied" : "unexpected_document";
          break;
        }
        if (response.status !== 200 || missing) {
          if (response.status >= 500) break;
          continue;
        }
        const report = parseDirectFiling(response.bytes, url, { retrievedAt: now().toISOString() });
        if (!report) {
          attempt.reason = "unexpected_document";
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
  for (const profile of active) for (const report of profile.campaignFinance.directReports!) {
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
  const standalone = independent.flatMap(p => p.campaignFinance.directReports!);
  return {
    ...(standalone.length ? { standalone } : {}),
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
type PreviousCoverage = { records: DirectProfile[]; directFilingChecks?: DirectFilingChecks };
async function previousDirectCoverage(root: string): Promise<PreviousCoverage> {
  try {
    const directory = path.join(root, "data/generated");
    const [raw, metadata] = await Promise.all([
      readFile(path.join(directory, "nevada-financial-coverage.json")),
      readFile(path.join(directory, "nevada-financial-coverage-audit.json"), "utf8"),
    ]);
    const audit = JSON.parse(metadata);
    if (audit.strictPassed !== true || digest(raw) !== audit.coverageSha256) return { records: [] };
    const previous: PreviousCoverage = JSON.parse(raw.toString("utf8"));
    if (!Array.isArray(previous.records)) return { records: [] };
    if (previous.directFilingChecks && directFilingAudit(previous.records, previous.directFilingChecks).length)
      return { records: [] };
    return { records: previous.records, directFilingChecks: previous.directFilingChecks };
  } catch { return { records: [] }; }
}

export async function previousDirectProfiles(root: string) {
  return (await previousDirectCoverage(root)).records;
}
