import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { CivicManifest } from "@/lib/dataops/artifact-policy";
import { validateManifest } from "@/lib/dataops/artifact-policy";
import { calendarEvidence, isUpcoming, nevadaDate, trackedBoards } from "@/lib/dataops/calendar-evidence";

import type { Ledger as SourceLedger } from "@/lib/financials/nevada-records";
import { reconcileCity } from "@/lib/financials/carson-reconciliation";
import { paymentSeries, registerEvidence } from "@/lib/financials/register-series";
import { laterVendorEvidence } from "@/lib/financials/carson-vendors";
import { buildStateEvidence, type StateCoverage } from "@/lib/financials/state-evidence";

const day = 86_400_000;
const sha = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const date = (v?: string | null) => typeof v === "string" && /^20\d\d-\d\d-\d\d(?:T[\d:.+-]+Z?)?$/.test(v) && Number.isFinite(Date.parse(v)) ? v : null;
const count = (v?: number) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
type Provider = { source_id: string; failures: number; meetings_parsed: number; notes?: string };
type Row = { providerId: string; strictBlocking: boolean; upcomingMeetings: number; calendarReviewDate?: string; newestKnownMeetingAt?: string; freshnessStatus: string; status: string };
type Calendar = { generatedAt: string; rows: Row[]; totals: { strictBlockingProviders: number } };
type Event = Parameters<typeof isUpcoming>[0] & { id: string; public_body_id?: string; governing_body?: string; meeting_summary?: string };
type Finance = { generatedAt: string; coverageSha256: string; coverageGeneratedAt: string; strictPassed: boolean; freshnessPassed: boolean; totals: Record<string, number> };
type Ledger = { status: string; retry?: { outcome: string }; data?: { latest?: string; checkedAt?: string; rows?: number; sha256?: string; rowsSha256?: string }; register?: SourceLedger["register"]; reconciliation?: SourceLedger["reconciliation"] };
type Run = { completedAt: string; stages?: { status: string; commands?: { status: string; command: string[] }[] }[] };

// Only read files bound to this release. A missing report must never fall back to
// an older file from the repository. Keep raw errors, links and commands private.
export function buildSourceHealth(root: string, manifest: Pick<CivicManifest, "files" | "createdAt">) {
  const at = Date.parse(manifest.createdAt);
  const evidence: Record<string, string> = {};
  function report<T>(name: string): T | undefined {
    const entry = manifest.files.find(file => file.path === "data/generated/" + name + ".json");
    if (!entry) return;
    const bytes = readFileSync(join(root, entry.path));
    if (sha(bytes) !== entry.sha256 || bytes.length !== entry.bytes) throw new Error("source_health_hash_mismatch:" + name);
    evidence[name] = entry.sha256;
    return JSON.parse(bytes.toString("utf8")) as T;
  }
  const recent = (s?: string | null) => !!date(s) && at - Date.parse(s!) <= day && Date.parse(s!) <= at + 300_000;
  const calendar = report<Calendar>("upcoming-meeting-coverage-audit");
  const providers = report<Provider[]>("public-meeting-provider-report");
  const events = report<Event[]>("events-runtime");
  const audit = report<Finance>("nevada-financial-coverage-audit");
  const records = report<Partial<Record<"carson" | "washoe", Ledger>>>("nevada-financial-records-runtime");
  const runs = ["dataops-pipeline-run", "dataops-pipeline-targeted-run", "meetings-pipeline-run", "meetings-pipeline-targeted-run"]
    .map(file => report<Run>(file)).filter((r): r is Run => !!r && recent(r.completedAt))
    .sort((a,b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const failures = runs[0]?.stages?.flatMap(s => s.status !== "failed" ? [] : !s.commands?.some(c => c.status === "failed") ? ["Other collection check"] : [
    ...(s.commands?.filter(c => c.status === "failed").map(c =>
      c.command.includes("scripts/audit-upcoming-meeting-coverage.ts") ? "Meeting calendars" :
      c.command.includes("scripts/audit-nevada-financial-coverage.ts") ? "Campaign finance" :
      c.command.includes("scripts/refresh-civic-database.ts") ? "Civic database sources" : "Other collection check") ?? []),
  ]);
  const calendarVerified = !!calendar && recent(calendar.generatedAt) && !!calendar.rows?.length && !!providers?.length && !!events?.length &&
    calendar.rows.filter(r => r.strictBlocking).length === calendar.totals?.strictBlockingProviders;
  const boards = trackedBoards.map(board => {
    const row = calendar?.rows?.find(r => r.providerId === board.id);
    const provider = providers?.find(p => p.source_id === board.id);
    const dates = events?.filter(e => (e.public_body_id?.startsWith("body-" + board.id + "-") || e.id.startsWith("meeting-" + board.id + "-")) &&
      board.match.test(e.governing_body ?? "") && isUpcoming(e, at)).sort((a,b) => Date.parse(a.meeting_date!) - Date.parse(b.meeting_date!));
    const flags = calendarEvidence(board.id, provider, row?.upcomingMeetings ?? 0, dates?.length);
    const checkedOn = dates?.flatMap(e => e.meeting_summary?.match(/^Schedule checked on (20\d\d-\d\d-\d\d)\./)?.[1] ?? []).sort()[0];
    const status = !calendarVerified || !row || !provider ? "unverified" :
      !dates?.length ? "no_board_date" : flags.failed || flags.retained ? "saved" :
      checkedOn ? "reviewed" : row.strictBlocking ? "partial" : "listed";
    return { id: board.id, status, denied: flags.denied, count: count(dates?.length), nextAt: date(dates?.[0]?.meeting_date), reviewedOn: date(checkedOn), providerDates: count(row?.upcomingMeetings) };
  });
  const gaps = calendar?.rows?.flatMap(row => {
    if (!/^[a-z0-9-]{1,100}$/.test(row.providerId)) return [];
    const provider = providers?.find(p => p.source_id === row.providerId);
    const board = boards.find(b => b.id === row.providerId);
    const flags = calendarEvidence(row.providerId, provider, row.upcomingMeetings, board?.count ?? undefined);
    if (!row.strictBlocking && !flags.failed && !flags.boardMissing) return [];
    if (flags.confirmedEmpty) return [];
    const reason = flags.denied ? "access_denied" : flags.failed ? "retrieval_failed" : flags.boardMissing ? "no_board_date" :
      flags.retained ? "retained" : row.freshnessStatus === "stale_calendar_review" ? "review_expired" : row.status === "adapter_gap" ? "unreadable" :
      row.strictBlocking ? "needs_review" : null;
    return reason ? [{ id: row.providerId, reason, blocking: row.strictBlocking === true, upcoming: count(row.upcomingMeetings), reviewedOn: date(row.calendarReviewDate) }] : [];
  }) ?? [];
  type Attempt = { url: string; status: string; deferredAt?: string; fetchedAt?: string; error?: string };
  const coverage = report<StateCoverage & { generatedAt: string; sourceHealth?: { attempts?: Attempt[] } }>("nevada-financial-coverage");
  const attempts = coverage?.sourceHealth?.attempts;
  const sources = (["www.transparencyusa.org", "api.open.fec.gov"] as const).flatMap(host => {
    const items = attempts?.filter(a => a.url?.startsWith("https://" + host + "/"));
    if (!items?.length) return [];
    return [{
      host, succeeded: items.filter(a => a.status === "fetched").length,
      restricted: items.some(a => /^HTTP (401|403|429)$/.test(a.error ?? "")),
      deferred: items.filter(a => a.deferredAt).length,
      reused: items.filter(a => a.status === "deferred" || a.status === "cached_after_error").length,
      unknownRetrieval: items.filter(a => (a.status === "deferred" || a.status === "cached_after_error") && !date(a.fetchedAt)).length,
    }];
  });
  const totals = audit?.totals;
  const state = coverage ? buildStateEvidence(coverage).summary : null;
  const finance = audit && totals && audit.strictPassed === true && state && coverage && coverage.generatedAt === audit.coverageGeneratedAt &&
    evidence["nevada-financial-coverage"] === audit.coverageSha256 &&
    date(audit.generatedAt) && date(audit.coverageGeneratedAt) ? {
      auditedAt: date(audit.generatedAt), collectedAt: date(audit.coverageGeneratedAt),
      state, fresh: audit.freshnessPassed === true && !state.blocked && state.bulk.status !== "unavailable" && !state.needsReview && !state.unavailable && recent(audit.generatedAt) && recent(audit.coverageGeneratedAt),
      sources, unverifiedLinks: state.unmatchedLinks,
      profiles: count(totals.auditedEntities), attempted: count(totals.sourceRequestsAttempted), succeeded: count(totals.sourceRequestsSucceeded),
      cachedAfterError: count(totals.sourceRequestsUsingCacheAfterError), deferred: count(totals.sourceChecksDeferred),
      unavailable: count(totals.sourcesUnavailable), reports: count(totals.officialReportCount), matches: count(totals.entitiesWithOfficialReports),
    } : null;
  const ledgers = (["carson", "washoe"] as const).map(area => {
    const ledger = records?.[area], data = ledger?.data, register = ledger?.register;
    const latest = date(data?.latest), checkedAt = date(data?.checkedAt);
    const hash = data?.sha256 && /^[a-f0-9]{64}$/.test(data.sha256) ? data.sha256 : null;
    const ageDays = latest && latest.length === 10 ? (Date.parse(nevadaDate(at)) - Date.parse(latest)) / day : null;
    const status = !hash || ageDays == null || ageDays < 0 || !count(data?.rows) ? "unverified" :
      ledger?.status !== "verified" || !recent(checkedAt) ? "held" : ageDays > 14 ? "lagging" : "recent";
    const s = area === "carson" && latest && hash ? paymentSeries(register, latest) : null;
    if (register?.status === "verified" && register.series && !s) throw new Error("invalid_verified_register_series");
    const series = s ? { through: s.through, count: s.afterLedger.count, documents: s.periods.length,
      held: s.held || !recent(s.checkedAt), checkedAt: s.checkedAt, missingRanges: s.gaps.length, earlyClearCount: s.afterLedger.earlyClearCount,
      ...registerEvidence(s) } : null;
    const invoices = area === "carson" ? reconcileCity(ledger?.reconciliation, data)?.summary ?? null : null;
    if (ledger?.reconciliation?.status === "verified" && !invoices) throw new Error("invalid_invoice_comparison");
    const laterVendors = area==="carson" ? laterVendorEvidence(ledger)?.summary ?? null : null;
    if (register?.status==="verified" && register.vendorChecks!==undefined && !laterVendors)
      throw new Error("invalid_later_vendor_comparison");
    return { area, status, series, invoices, laterVendors, latest, checkedAt, ageDays, recheck: ledger?.retry ? ledger.retry.outcome === "matched_previous" ? "matched_previous" : "unresolved" : null, rows: count(data?.rows), sha256: hash,
      rowsSha256: data?.rowsSha256 && /^[a-f0-9]{64}$/.test(data.rowsSha256) ? data.rowsSha256 : null,
      register: !register?.series && register?.status === "verified" && date(register.data?.start) && date(register.data?.end) && count(register.data?.count)
        ? { start: date(register.data?.start), end: date(register.data?.end), count: count(register.data?.count) } : null };
  });
  const complete = !!finance?.fresh && finance.profiles !== null && !finance.state.unmatchedLinks && !finance.state.deferred && finance.deferred === 0 && finance.unavailable === 0 && finance.cachedAfterError === 0 && calendarVerified && !gaps.length && boards.every(b => b.status === "listed") &&
    ledgers.every(l => l.status === "recent" && !l.invoices?.held && !l.invoices?.reviewNeeded && !l.series?.held && !l.series?.missingRanges) && failures?.length === 0 && !!runs[0]?.stages?.length;
  return { schema: 1, complete, lastRunAt: date(runs[0]?.completedAt), failures: failures ?? null,
    calendars: { auditedAt: date(calendar?.generatedAt), verified: calendarVerified, blocking: count(calendar?.totals?.strictBlockingProviders), boards, gaps },
    finance, ledgers, evidence };
}

export type SourceHealth = ReturnType<typeof buildSourceHealth>;

export function summarizeHealth(h: SourceHealth) {
  const lines = ["## Civic source checks", "", "Latest collection failures — " + (h.failures ? h.failures.join(", ") || "none" : "unknown"),
    "Calendar checks requiring attention — " + (h.calendars.blocking ?? "unknown"),
    ...h.calendars.gaps.map(g => "- " + g.id + " · " + g.reason + " · " + (g.upcoming ?? "unknown") + " listed"),
    "", h.finance ? "Finance checks — " + h.finance.succeeded + " succeeded, " + h.finance.deferred + " deferred, " + h.finance.unavailable + " unavailable" : "Finance evidence unverified",
    ...(h.finance?.state ? ["- Nevada SOS · " + h.finance.state.published + " distinct forms · " + h.finance.state.verified +
      " confirmed this run · " + h.finance.state.unmatchedLinks + " unmatched links" + (h.finance.state.blocked ? " · access restricted" : "")] : []),
    ...h.ledgers.flatMap(l => l.invoices ? ["- Carson City · " + l.invoices.invoices + " ledger invoice references across " +
      l.invoices.reviewed.count + " checks · " + l.invoices.cleared.count + " marked cleared · " + l.invoices.unconfirmed.count +
      " awaiting register evidence" + (l.invoices.held ? " · last saved copy" : "")] : []),
    ...h.ledgers.flatMap(l => l.series ? ["- Carson registers · " + l.series.count + " entries after ledger through " + l.series.through +
      " · " + l.series.missingRanges + " gaps" + (l.series.held ? " · last saved copy" : "")] : []),
    ...h.ledgers.map(l => "- " + l.area + " checkbook · " + l.status + " · through " + (l.latest ?? "unknown")), ""];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  console.log(lines.join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.argv[2] ?? ".local/civic-release-handoff";
  const manifest = validateManifest(JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8")), "release");
  const health = buildSourceHealth(directory, manifest);
  console.log(JSON.stringify({ id: manifest.id, createdAt: manifest.createdAt, sourceCommit: manifest.sourceCommit, health }, null, 2));
}
