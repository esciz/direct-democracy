import archiveSeed from "../../data/seed/nevada-sos-archived-2026.json";
import standaloneSeed from "../../data/seed/nevada-sos-standalone-2026.json";
import type { OfficialReport } from "./official-reports";
import type { FilingLead } from "./legislative-filings";

// A single official C&E form, never a campaign balance or a cycle aggregate.
// All money is integer cents. The raw document can contain home addresses and
// signatures, so only this fixed projection and its document digest may leave
// the verifier. A timestamp from extraction is not a retrieval timestamp.
export type DirectReport = {
  sourceKind: "nevada_sos"; sourceUrl: string; sha256: string;
  retrievedAt: string | null; extractedAt: string | null;
  candidate: string; office: string; reportingPeriod: string; periodStart: string; periodEnd: string;
  filedOn: string; amended: boolean; raisedCents: number; spentCents: number;
  status: "verified" | "retained" | "archived" | "review";
};

export type DirectProfile = {
  entityType: string; entityId: string; name: string; office: string; jurisdiction: string; electionYear: number;
  campaignFinance: {
    snapshot: unknown;
    officialReports?: OfficialReport[]; officialReportLeads?: FilingLead[]; directReports?: DirectReport[];
  };
};

export type DirectAttempt = {
  sourceUrl: string; attemptedAt: string;
  outcome: "verified" | "blocked" | "needs_review" | "unavailable";
  reason: "access_denied" | "unexpected_document" | "identity_or_period" | "changed_totals" |
    "retrieval_failed" | "ambiguous_version" | null;
  sha256: string | null;
};

export type DirectFilingChecks = {
  eligible: number; attempted: number; verified: number; retained: number; archived: number;
  needsReview: number; unavailable: number; deferred: number; blocked: boolean;
  blockedUntil: string | null; attempts: DirectAttempt[]; pendingReview: DirectAttempt[];
  standalone?: DirectReport[];
};

// The portal encodes the same identifier once or twice. Compare the literal
// identifier after decoding, never a fuzzy candidate URL or a source slug.
export function sosReportKey(value: string) {
  if (typeof value !== "string" || value.length > 512 ||
      !/^https:\/\/www\.nvsos\.gov\/SOSCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?syn=(?:[a-z0-9]|%[a-f\d]{2})+$/i.test(value)) return null;
  try {
    const key = decodeURIComponent(decodeURIComponent(value.slice(value.indexOf("=") + 1)));
    return /^[\w+/=-]{8,160}$/.test(key) ? key : null;
  } catch { return null; }
}

export function validSosReportUrl(value: unknown): value is string {
  return typeof value === "string" && sosReportKey(value) !== null;
}

export function reportingQuarter(year: number, quarter: number) {
  const period = [
    ["Jan to Mar", "01-01", "03-31"], ["Apr to Jun", "04-01", "06-30"],
    ["Jul to Sep", "07-01", "09-30"], ["Oct to Dec", "10-01", "12-31"],
  ][quarter - 1];
  if (!period || !Number.isInteger(year) || year < 2000 || year > 2199) return null;
  return {
    reportingPeriod: period[0] + " " + year + " (Report " + quarter + ")",
    periodStart: year + "-" + period[1], periodEnd: year + "-" + period[2],
  };
}

// Different ballot names observed in the Dec 18 review apply solely to a
// previously reviewed URL and office. They never authorize discovery joins.
const reviewedNames: Record<string, string> = {
  "Chris Sarman": "Christopher Sarman",
  "Mariluz Garcia": "Marialuz Cristina Garcia",
  "Troy Regas": "Troy Philip Regas",
  "Wes Duncan": "Wesley K. Duncan",
  "Sheena Harvey": "Sheena Rose Harvey",
};

function validDay(value: string) {
  return /^20\d\d-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function validStamp(value: string | null) {
  return !!value && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value && Date.parse(value) <= Date.now() + 60_000;
}

const allowedKeys = new Set(["sourceKind", "sourceUrl", "sha256", "retrievedAt", "extractedAt",
  "candidate", "office", "reportingPeriod", "periodStart", "periodEnd", "filedOn", "amended",
  "raisedCents", "spentCents", "status"]);

export function validDirectReport(value: unknown, profile: DirectProfile): value is DirectReport {
  if (!value || typeof value !== "object" || Object.keys(value).some(k => !allowedKeys.has(k))) return false;
  const r = value as DirectReport;
  if (r.sourceKind !== "nevada_sos" || !validSosReportUrl(r.sourceUrl) || !/^[a-f0-9]{64}$/.test(r.sha256) ||
      !["verified", "retained", "review", "archived"].includes(r.status) ||
      typeof r.amended !== "boolean" || ![r.raisedCents, r.spentCents].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !validDay(r.filedOn) || r.filedOn < r.periodEnd ||
      (r.extractedAt !== null && !validStamp(r.extractedAt))) return false;
  if (r.retrievedAt === null) {
    if (!["archived", "review"].includes(r.status) || !validStamp(r.extractedAt)) return false;
  } else if (!validStamp(r.retrievedAt) || r.status === "archived") return false;
  if (r.filedOn > (r.retrievedAt ?? r.extractedAt!).slice(0, 10)) return false;
  const pin = archivePins.get(sosReportKey(r.sourceUrl)!);
  if (pin) {
    if (r.sourceUrl !== pin.sourceUrl) return false;
    if (r.retrievedAt === null) {
      if (r.sha256 !== pin.sha256 || r.extractedAt !== pin.extractedAt) return false;
    } else if (r.extractedAt !== null || r.retrievedAt < pin.extractedAt) return false;
  }
  return validDirectIdentity(r, profile);
}

export type DirectIdentity = Pick<DirectReport, "sourceUrl" | "candidate" | "office" | "reportingPeriod" |
  "periodStart" | "periodEnd" | "filedOn" | "amended" | "raisedCents" | "spentCents">;

// The office header is authoritative. The adjacent district field is free
// text, so accept one matching number and reject conflicting chambers.
export function districtMatchesOffice(office: string, district: string) {
  const label = district.trim();
  if (!label) return true;
  if (/\b(?:AD(?=\s*\d)|Assembly\b)/i.test(label) && !/\bAssembly\b/i.test(office)) return false;
  if (/\b(?:SD(?=\s*\d)|Senat(?:e|or)\b)/i.test(label) && !/\bSenate\b/i.test(office)) return false;
  if (/\bCommissioner\b/i.test(label) && !/\bCommissioner\b/i.test(office)) return false;
  const numbers = label.match(/\d+/g) ?? [];
  const seat = /\bDistrict (\d{1,2}|[A-Z])$/i.exec(office)?.[1];
  if (numbers.length) return numbers.length === 1 && !!seat && Number(seat) === Number(numbers[0]);
  const letter = /^(?:District\s+)?([a-z])$/i.exec(label)?.[1];
  return !letter || letter.toUpperCase() === seat?.toUpperCase();
}

// Forms with unresolved or duplicated directory identities are attached only
// to the printed name, office and exact state identifier. They are never aliases.
const archivePins = new Map(archiveSeed.reports.map(r => [sosReportKey(r.sourceUrl)!, r]));
export type StandaloneProfile = DirectProfile & { entityType: "standalone"; forms: DirectIdentity[] };

function groupStandaloneForms() {
  const owners = new Map<string, StandaloneProfile>();
  const ids = new Set<string>();
  const rows: Array<typeof standaloneSeed.reports[number] | typeof archiveSeed.reports[number]> =
    [...standaloneSeed.reports, ...archiveSeed.reports];
  for (const r of rows) {
    const key = sosReportKey(r.sourceUrl);
    const year = "sha256" in r ? archiveSeed.year : standaloneSeed.year;
    const cutoff = "sha256" in r ? r.extractedAt.slice(0, 10) : standaloneSeed.observedOn;
    const validSource = "sha256" in r
      ? /^(Governor|State Controller)$/.test(r.office) && r.district === "" &&
        validStamp(r.extractedAt) && /^[a-f0-9]{64}$/.test(r.sha256)
      : /^State (Assembly|Senate), District [1-9]\d?$/.test(r.office) && districtMatchesOffice(r.office, r.district);
    const dates = reportingQuarter(year, r.quarter);
    const lines = r.linesCents;
    const sum = (first: number, end: number) => lines.slice(first, end).reduce((s,n) => s + n, 0);
    if (!key || ids.has(key) || !dates || year !== 2026 || !validDay(cutoff) || !validSource ||
        !r.candidate.trim() || r.candidate !== r.candidate.trim() || typeof r.amended !== "boolean" ||
        !validDay(r.filedOn) || r.filedOn < dates.periodEnd || r.filedOn > cutoff ||
        !Array.isArray(lines) || lines.length !== 12 || !lines.every(c => Number.isSafeInteger(c) && c >= 0) ||
        sum(0,7) !== lines[7] || sum(8,11) !== lines[11]) throw new Error("Invalid standalone state report");
    ids.add(key);
    const entityId = JSON.stringify([year, r.candidate, r.office]);
    const owner = owners.get(entityId) ?? {
      entityId, entityType: "standalone", office: r.office, name: r.candidate, jurisdiction: "Nevada",
      electionYear: year, campaignFinance: { snapshot: null, directReports: [] }, forms: [] as DirectIdentity[],
    };
    if (owner.forms.some(f => f.periodStart === dates.periodStart)) throw new Error("Ambiguous standalone state report");
    owner.forms.push({ candidate: r.candidate, office: r.office, sourceUrl: r.sourceUrl, filedOn: r.filedOn,
      amended: r.amended, ...dates, raisedCents: lines[7], spentCents: lines[11] });
    owners.set(entityId, owner);
  }
  return [...owners.values()];
}

const standalone = groupStandaloneForms();
const standaloneIndex = new Map(standalone.flatMap(p => p.forms.map(form =>
  [sosReportKey(form.sourceUrl)!, { owner: p.entityId, form }] as const)));

export function standaloneProfiles(): StandaloneProfile[] {
  return structuredClone(standalone);
}

export function standaloneOwner(sourceUrl: string) {
  return standaloneIndex.get(sosReportKey(sourceUrl) ?? "")?.owner ?? null;
}

export function validDirectIdentity(r: DirectIdentity, profile: DirectProfile) {
  if (!r || !validSosReportUrl(r.sourceUrl) || typeof r.amended !== "boolean" ||
      ![r.raisedCents, r.spentCents].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !validDay(r.filedOn) || r.filedOn < r.periodEnd) return false;
  const quarter = Number(/\(Report ([1-4])\)$/.exec(r.reportingPeriod)?.[1]);
  const dates = reportingQuarter(profile.electionYear, quarter);
  if (!dates || dates.reportingPeriod !== r.reportingPeriod || dates.periodStart !== r.periodStart || dates.periodEnd !== r.periodEnd) return false;
  const key = sosReportKey(r.sourceUrl);
  const binding = standaloneIndex.get(key!);
  if (binding || profile.entityType === "standalone") {
    if (!binding || profile.entityType !== "standalone" || profile.entityId !== binding.owner ||
        profile.name !== r.candidate || profile.office !== r.office || profile.jurisdiction !== "Nevada") return false;
    const expected = binding.form;
    return r.candidate === expected.candidate && r.office === expected.office &&
      r.periodStart === expected.periodStart && r.periodEnd === expected.periodEnd &&
      r.filedOn === expected.filedOn && r.amended === expected.amended &&
      r.raisedCents === expected.raisedCents && r.spentCents === expected.spentCents;
  }
  const review = profile.campaignFinance.officialReports?.find(form => sosReportKey(form.sourceUrl) === key);
  if (review) {
    return profile.entityType === "candidate" && /^Washoe County(?:, Nevada)?$/.test(profile.jurisdiction) &&
      (r.candidate === review.candidate || r.candidate === reviewedNames[review.candidate]) &&
      r.office === review.office && r.periodStart === review.periodStart && r.periodEnd === review.periodEnd &&
      r.filedOn === review.filedOn && r.amended === review.amended &&
      r.raisedCents === review.raisedCents && r.spentCents === review.spentCents;
  }

  if (profile.jurisdiction !== "Nevada" || r.candidate !== profile.name) return false;
  const seat = /^(?:State|Nevada) (Assembly|Senate),? District (\d{1,2})$/.exec(profile.office);
  if (!seat) return profile.entityType === "candidate" && r.office === profile.office &&
    /^(Attorney General|Governor|State Controller|Lieutenant Governor|State Treasurer|Secretary of State)$/.test(profile.office);
  return new RegExp("^(?:State )?" + seat[1] + ",? District " + seat[2] + "$").test(r.office);
}

export function validDirectAttempt(a: DirectAttempt) {
  return !!a && validSosReportUrl(a.sourceUrl) && validStamp(a.attemptedAt) &&
    ["verified", "unavailable", "needs_review", "blocked"].includes(a.outcome) &&
    (a.reason === null || ["access_denied", "unexpected_document", "identity_or_period", "changed_totals",
      "retrieval_failed", "ambiguous_version"].includes(a.reason)) &&
    (a.sha256 === null || /^[a-f0-9]{64}$/.test(a.sha256)) &&
    Object.keys(a).every(field => ["sourceUrl", "attemptedAt", "outcome", "reason", "sha256"].includes(field));
}

// Fail closed on mismatched totals, leaked fields, duplicated forms, or an
// attempt log that cannot account for every newly verified observation.
export function directFilingAudit(records: DirectProfile[], checks: DirectFilingChecks | undefined) {
  const errors = new Set<string>();
  const keys = new Set<string>();
  const attempts = Array.isArray(checks?.attempts) ? checks.attempts : [];
  const seen = new Set<string>();
  const totals = { verified: 0, retained: 0, archived: 0, review: 0 };
  let denied = false;
  for (const a of attempts) {
    const key = sosReportKey(a?.sourceUrl);
    if (!key || seen.has(key) || denied || !validDirectAttempt(a))
      errors.add("invalid_direct_attempt");
    if (key) seen.add(key);
    if (a?.outcome === "blocked") denied = true;
  }
  const independent = standaloneProfiles();
  if (checks?.standalone !== undefined && !Array.isArray(checks.standalone)) errors.add("invalid_standalone_reports");
  for (const report of Array.isArray(checks?.standalone) ? checks.standalone : []) {
    const owner = standaloneOwner(report?.sourceUrl);
    const profile = independent.find(p => p.entityId === owner);
    if (!profile) errors.add("unrecognized_standalone_report");
    else profile.campaignFinance.directReports!.push(report);
  }
  if (records.some(p => p.entityType === "standalone")) errors.add("misplaced_standalone_profile");
  for (const row of [...records, ...independent]) {
    const forms = row.campaignFinance.directReports;
    if (forms == null) continue;
    if (!Array.isArray(forms)) { errors.add("invalid_direct_reports"); continue; }
    for (const r of forms) {
      const key = sosReportKey(r?.sourceUrl);
      if (!key || keys.has(key) || !validDirectReport(r, row)) {
        errors.add(row.entityType + ":" + row.entityId);
        continue;
      }
      keys.add(key);
      totals[r.status]++;
      if (r.status === "verified" && !attempts.some(a => a.outcome === "verified" &&
          sosReportKey(a.sourceUrl) === key && a.sha256 === r.sha256 && a.attemptedAt <= r.retrievedAt!))
        errors.add("missing_verification_attempt");
      if (r.status !== "review" && forms.some(other => other !== r && other?.periodStart === r.periodStart))
        errors.add("ambiguous_direct_version");
    }
  }
  if (checks) {
    if (checks.pendingReview && (!Array.isArray(checks.pendingReview) ||
        checks.pendingReview.some(a => !validDirectAttempt(a) || a.outcome !== "needs_review")))
      errors.add("invalid_pending_review");
    if (checks.blocked !== Boolean(checks.blockedUntil) || (checks.blockedUntil && !Number.isFinite(Date.parse(checks.blockedUntil))) ||
        checks.attempted !== attempts.length || attempts.length > 12 || (denied && !checks.blocked) ||
        checks.verified !== totals.verified || attempts.filter(a => a.outcome === "verified").length !== totals.verified ||
        checks.retained !== totals.retained || checks.archived !== totals.archived || checks.needsReview < totals.review ||
        checks.eligible !== checks.attempted + checks.deferred || checks.eligible < keys.size ||
        checks.unavailable !== attempts.filter(a => a.outcome === "blocked" || a.outcome === "unavailable").length)
      errors.add("inconsistent_direct_checks");
  } else if (keys.size) errors.add("missing_direct_checks");
  return [...errors];
}


export function directFreshnessFailures(checks: DirectFilingChecks | undefined) {
  if (!checks) return [];
  if (checks.blocked) return ["Nevada Secretary of State denied access or returned an unexpected page. The direct filing refresh stopped and prior evidence retained its original dates."];
  if (checks.unavailable) return [checks.unavailable + " direct Nevada filing checks could not be completed."];
  if (checks.needsReview || checks.pendingReview?.length || checks.attempts.some(row => row.outcome === "needs_review"))
    return ["An official Nevada filing changed or could not be verified against the expected race and period."];
  return [];
}
