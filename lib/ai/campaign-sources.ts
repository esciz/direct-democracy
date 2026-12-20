import { createHash } from "node:crypto";
import { supportsNevadaAggregate } from "@/lib/financials/authority";
import { financialSourceFreshness } from "@/lib/financials/source-freshness";
import type review from "../../data/seed/nevada-records-dec-2026.json";
import { site } from "./site";

type Contributor = { name: string; cents: number; type: string; date?: string; row?: number; entry?: number };
type DirectoryRow = {
  entityType: "candidate" | "official"; entityId: string;
  name: string; office: string; jurisdiction: string; electionYear: number;
  campaignFinance?: {
    status: string; matchConfidence: number; fecCandidateId?: string;
    snapshot?: {
      sourceKind: "transparency_usa" | "fec"; sourceUrl: string; cycleYear: number;
      periodStart: string | null; periodEnd: string | null; sourceCheckedAt: string | null;
      totalRaised: number; totalSpent: number; cashOnHand: number | null;
      topContributors?: { name: string; type: string; amount: number }[];
    };
  };
};
type Directory = { records?: DirectoryRow[]; sourceHealth?: unknown };
type Review = Pick<typeof review, "asOf" | "reports" | "gifts">;

export type Campaign = {
  candidateId: string; name: string; office: string; jurisdiction: string; jurisdictionName: string;
  profileType: "candidate" | "official" | "filing";
  sourceKind: "transparency_usa" | "fec" | "nevada_sos"; sourceUrl: string; url: string;
  period: "quarter" | "annual" | "cycle"; cycle: number | null;
  periodStart: string | null; periodEnd: string | null;
  checkedOn: string | null; freshness: string | null;
  raisedCents: number; spentCents: number; cashOnHandCents: number | null;
  filedOn?: string | null; amended?: boolean; refundIncludedCents?: number;
  donors: Contributor[]; donorsWithheld: boolean;
};

export function district(value: string) {
  const name = value.trim().replace(/, Nevada$/i, "");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const id = slug === "carson-city" || slug === "carson-city-county" ? "carson" : slug === "washoe-county" ? "washoe" : slug;
  return { jurisdiction: id, jurisdictionName: name };
}

// A candidate ID refers to one sourced observation, never a name-based join
// across offices, years, providers or different versions of a filing.
function identifier(kind: Campaign["sourceKind"], url: string) {
  return (kind === "nevada_sos" ? "filing" : kind === "fec" ? "fec" : "cycle") + "-" +
    createHash("sha256").update(url).digest("hex").slice(0, 24);
}

function label(value: unknown): value is string {
  return typeof value === "string" && value.length <= 160 && /\p{L}/u.test(value)
    && !/[<>@\x00-\x1f]|:\/\/|\bP\.?\s*O\.?\s+Box\b|\b\d+\s+.+\s+(?:St|Ave|Rd|Dr|Blvd|Way|Ln|Street|Road|Avenue|Drive|Lane|Boulevard)\b|\d{3}[-. )]+\d{3}[-. ]+\d{4}/i.test(value);
}

function day(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(?:T[0-9:.]+Z)?$/.test(value)) return null;
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value.slice(0, 10) ? value.slice(0, 10) : null;
}

function cents(amount: number | null) {
  if (typeof amount !== "number") return null;
  const n = Math.round(amount * 100);
  return Number.isSafeInteger(n) && Math.abs(amount * 100 - n) < 0.0001 ? n : null;
}

function directoryRecord(row: DirectoryRow, health: unknown): Campaign | null {
  const finance = row?.campaignFinance, s = finance?.snapshot;
  if (!s || finance?.matchConfidence !== 1 || !["candidate", "official"].includes(row.entityType)
      || !label(row.name) || !label(row.office) || !label(row.jurisdiction) || typeof row.entityId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.entityId)
      || !Number.isInteger(s.cycleYear) || s.cycleYear !== row.electionYear || s.cycleYear < 1900 || s.cycleYear > 2200
      || typeof s.sourceUrl !== "string" || s.sourceUrl.length > 512) return null;
  const url = s.sourceUrl, year = s.cycleYear;
  const start = day(s.periodStart), end = day(s.periodEnd);
  if ((s.periodStart != null && !start) || (s.periodEnd != null && !end) || (start && end && end < start)) return null;
  if (s.sourceKind === "fec") {
    if (finance.status !== "verified_totals" || !/^[HSP]\d[A-Z0-9]{7}$/.test(finance.fecCandidateId ?? "")
      || url !== "https://www.fec.gov/data/candidate/" + finance.fecCandidateId + "/?cycle=" + year + "&election_full=false") return null;
  } else if (!supportsNevadaAggregate(row.office) || s.sourceKind !== "transparency_usa" || finance.status !== "derived_totals"
    || start !== (year - 1) + "-01-01"
    || !/^https:\/\/www\.transparencyusa\.org\/nv\/candidate\/[a-z0-9-]+\?cycle=\d{4}-election-cycle$/i.test(url)
    || !url.endsWith("cycle=" + year + "-election-cycle")) return null;
  const raisedCents = cents(s.totalRaised), spentCents = cents(s.totalSpent);
  if (raisedCents === null || spentCents === null || raisedCents < 0 || spentCents < 0) return null;

  // Only this cycle's source list. The parent finance object also carries
  // all-cycle data, which must never be attributed to a single cycle.
  const donors: Contributor[] = [];
  const items = s.sourceKind === "transparency_usa" && Array.isArray(s.topContributors) ? s.topContributors : [];
  for (const item of items.slice(0, 10)) {
    const amount = cents(item?.amount);
    if (!label(item?.name) || !["ENTITY", "INDIVIDUAL"].includes(item.type) || !amount || amount < 0
        || donors.some(d => d.name === item.name.trim())) break;
    donors.push({ name: item.name.trim(), type: item.type, cents: amount });
  }
  const donorsWithheld = donors.length !== items.length;
  const healthInfo = financialSourceFreshness(health, url, s.sourceCheckedAt);
  const checkedOn = day(healthInfo ? healthInfo.retrievedAt : s.sourceCheckedAt);
  return {
    candidateId: identifier(s.sourceKind, url), name: row.name, office: row.office, ...district(row.jurisdiction),
    profileType: row.entityType, sourceKind: s.sourceKind, sourceUrl: url,
    url: site + "/" + row.entityType + "s/" + row.entityId, period: "cycle", cycle: year,
    periodStart: start, periodEnd: end, checkedOn,
    freshness: healthInfo?.note ?? (checkedOn ? null : "Source retrieval date unknown."),
    raisedCents, spentCents, cashOnHandCents: s.sourceKind === "fec" ? cents(s.cashOnHand) : null,
    donors: donorsWithheld ? [] : donors, donorsWithheld,
  };
}

function reportingDates(period: string) {
  const annual = /^(\d{4}) \(Annual\)$/.exec(period);
  if (annual) return { period: "annual" as const, periodStart: annual[1] + "-01-01", periodEnd: annual[1] + "-12-31" };
  const match = /^(.+) (\d{4}) \(Report ([1-4])\)$/.exec(period);
  if (!match) return null;
  const [label, start, end] = [
    ["Jan to Mar", "-01-01", "-03-31"], ["Apr to Jun", "-04-01", "-06-30"],
    ["Jul to Sep", "-07-01", "-09-30"], ["Oct to Dec", "-10-01", "-12-31"],
  ][Number(match[3]) - 1];
  return match[1] === label ? { period: "quarter" as const, periodStart: match[2] + start, periodEnd: match[2] + end } : null;
}

// Match the selected forms in /records. Retain annual and unspecified-office
// forms independently, including refunds in line 8 and in-kind entries by type.
function filings(review: Review) {
  const forms = new Map<string, Campaign[]>();
  const indexed = new Map<number, Campaign>();
  if (!Array.isArray(review?.reports)) return [];
  review.reports.forEach((r, index) => {
    const dates = r && typeof r.period === "string" && reportingDates(r.period);
    if (!dates || !label(r.candidate) || !label(r.office) || typeof r.url !== "string" || r.url.length > 512
      || !/^https:\/\/www\.nvsos\.gov\/SOSCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?syn=(?:[a-z0-9]|%[a-f\d]{2})+$/i.test(r.url)
      || ![r.raised, r.spent, r.refund].every(n => Number.isSafeInteger(n) && n >= 0) || typeof r.amended !== "boolean") return;
    const place = r.scope === "Washoe" ? "Washoe County" : r.scope === "Other office" && /^City of Sparks,/.test(r.office) ? "Sparks"
      : r.scope === "Unspecified" ? "Unspecified" : null;
    if (!place) return;
    const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(r.filed);
    const filedOn = date && day([date[3], date[1].padStart(2, "0"), date[2].padStart(2, "0")].join("-"));
    const form: Campaign = {
      candidateId: identifier("nevada_sos", r.url), name: r.candidate, office: r.office, ...district(place),
      profileType: "filing", sourceKind: "nevada_sos", sourceUrl: r.url,
      url: site + "/records?section=campaigns&q=" + encodeURIComponent(r.candidate),
      ...dates, cycle: null, checkedOn: day(review.asOf), freshness: null, filedOn, amended: r.amended,
      raisedCents: r.raised, spentCents: r.spent, cashOnHandCents: null, refundIncludedCents: r.refund,
      donors: [], donorsWithheld: false,
    };
    const key = JSON.stringify([r.candidate, r.office, place, r.period]);
    const versions = forms.get(key) ?? [];
    versions.push(form);
    forms.set(key, versions);
    indexed.set(index, form);
  });
  for (const g of Array.isArray(review.gifts) ? review.gifts : []) {
    const form = indexed.get(g?.report);
    if (!form) continue;
    if (!label(g.name) || !day(g.date) || g.date < form.periodStart! || g.date > form.periodEnd!
        || !["Monetary", "In-kind"].includes(g.type) || ![g.cents, g.row, g.entry].every(n => Number.isSafeInteger(n) && n > 0)
        || form.donors.length >= 25 || form.donors.some(d => d.row === g.row && d.entry === g.entry && d.type === g.type)) {
      form.donorsWithheld = true;
      continue;
    }
    form.donors.push({ name: g.name, type: g.type, cents: g.cents, date: g.date, row: g.row, entry: g.entry });
  }
  return [...forms.values()].flatMap(versions => {
    const selected = versions.length === 1 ? versions : versions.filter(v => v.amended);
    return selected.length === 1 ? selected : [];
  });
}

export function publicCampaigns(directory: Directory, review: Review) {
  const byUrl = new Map<string, Campaign[]>();
  const add = (record: Campaign) => {
    const entries = byUrl.get(record.sourceUrl) ?? [];
    entries.push(record);
    byUrl.set(record.sourceUrl, entries);
  };
  for (const form of filings(review)) add(form);
  for (const row of Array.isArray(directory?.records) ? directory.records : []) {
    const projection = directoryRecord(row, directory.sourceHealth);
    if (projection) add(projection);
  }
  // The same source can be reused on a candidate and an incumbent page.
  // Prefer its candidate record and reject contradictory same-role matches.
  return [...byUrl.values()].flatMap(group => {
    const candidates = group.filter(r => r.profileType === "candidate");
    const rows = candidates.length ? candidates : group;
    const key = ({ url: _url, ...rest }: Campaign) => JSON.stringify(rest);
    return rows.every(r => key(r) === key(rows[0])) ? [rows[0]] : [];
  }).sort((a, b) => a.name.localeCompare(b.name) || (b.periodStart ?? "").localeCompare(a.periodStart ?? "") || a.office.localeCompare(b.office));
}
