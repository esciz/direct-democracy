import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { district, publicCampaigns, type Campaign } from "./campaign-sources";

const directory = join(process.cwd(), "data/generated/nevada-financial-coverage.json");
const review = join(process.cwd(), "data/seed/nevada-records-dec-2026.json");
const scope = "Each candidateId covers one filing or provider cycle. Check the office, period, source and profile type. Official profiles do not establish candidacy. Dollar figures are in US cents. Sources can overlap. Never add them together.";
const donors = "Donors include selected LLC entries on Nevada filings and partial cycle lists from Transparency USA. Empty lists do not establish zero contributions. A name alone cannot establish identity, ownership or influence.";

function version(file: string) {
  try {
    const { ino, mtimeMs, size } = statSync(file);
    return [ino, mtimeMs, size].join(":");
  } catch { return "missing"; }
}

function read(file: string) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch { return null; }
}

// Deployment artifacts can be replaced independently. Re-project after a
// refresh and never serve the previous file when its replacement is missing.
let cache: { version: string; records: Campaign[] } | undefined;
function inventory() {
  const current = version(directory) + "|" + version(review);
  if (cache?.version !== current) cache = { version: current, records: publicCampaigns(read(directory), read(review)) };
  return cache.records;
}

export function campaignCoverage() {
  const counts = new Map<string, { id: string; name: string; count: number }>();
  for (const r of inventory()) {
    const area = counts.get(r.jurisdiction) ?? { id: r.jurisdiction, name: r.jurisdictionName, count: 0 };
    area.count++;
    counts.set(area.id, area);
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function normalize(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function matches(r: Campaign, words: string[]) {
  const context = normalize([r.name, r.office, r.jurisdictionName, r.sourceKind, r.period, r.cycle, r.periodStart, r.periodEnd,
    r.filedOn, r.amended && "amended", r.period === "quarter" && "Q" + Math.ceil(Number(r.periodStart?.slice(5, 7)) / 3)]
    .filter(Boolean).join(" "));
  const remaining = words.filter(w => !context.includes(w));
  // Match donor words on one entry so two unrelated labels cannot create a hit.
  return !remaining.length || r.donors.some(d => {
    const value = normalize([d.name, d.type, d.date, d.cents / 100].join(" "));
    return remaining.every(word => value.includes(word));
  });
}

function validId(id: unknown): id is string {
  return typeof id === "string" && /^(?:filing|cycle|fec)-[a-f0-9]{24}$/.test(id);
}

export function searchCampaigns(options: { query?: string; jurisdiction?: string; limit?: number; candidateId?: string } = {}) {
  const { query = "", jurisdiction = "", candidateId, limit = 10 } = options;
  const ok = typeof query === "string" && query.length <= 100 && (!query.trim() || normalize(query))
    && typeof jurisdiction === "string" && jurisdiction.length <= 80 && (!jurisdiction.trim() || district(jurisdiction).jurisdiction)
    && (candidateId === undefined || validId(candidateId));
  const take = Number.isFinite(limit) ? Math.max(1, Math.min(20, Math.floor(limit))) : 10;
  const words = ok ? normalize(query.replace(/(\d),(?=\d{3}\b)/g, "$1")).split(" ").filter(Boolean) : [];
  const area = ok && district(jurisdiction).jurisdiction;
  // A district number must match the office, even when a date or donation also contains that digit.
  const officeDistrict = words.join(" ").match(/\bdistrict (\d+)\b/)?.[1];
  const hits = ok ? inventory().filter(r => (!candidateId || r.candidateId === candidateId) && (!area || r.jurisdiction === area)
    && (!officeDistrict || normalize(r.office ?? "").match(/\bdistrict (\d+)\b/)?.[1] === officeDistrict)
    && (!words.length || matches(r, words))) : [];
  return {
    records: structuredClone(hits.slice(0, take)), total: hits.length, truncated: hits.length > take,
    note: [scope, donors, "A null period end means the filing cutoff is unknown. Results can be incomplete or out of date."].join(" "),
  };
}

export function compareCandidates({ ids }: { ids: string[] }) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4 || !ids.every(validId) || new Set(ids).size !== ids.length) return null;
  const rows = inventory();
  const candidates: Campaign[] = [];
  for (const id of ids) {
    const candidate = rows.find(r => r.candidateId === id);
    if (!candidate) return null;
    candidates.push(candidate);
  }

  const [first] = candidates;
  const sameBasis = candidates.every(c => c.sourceKind === first.sourceKind && c.period === first.period
    && c.cycle === first.cycle && c.jurisdiction !== "unspecified");
  const sameStart = first.periodStart && candidates.every(c => c.periodStart === first.periodStart);
  const sameEnd = first.periodEnd && candidates.every(c => c.periodEnd === first.periodEnd);
  const approximate = first.sourceKind === "transparency_usa" && candidates.every(c => c.periodEnd === null);
  const metrics: { field: string; valuesCents: number[] }[] = [];
  if (sameBasis && sameStart && (sameEnd || approximate)) {
    metrics.push({ field: "raisedCents", valuesCents: candidates.map(c => c.raisedCents) },
      { field: "spentCents", valuesCents: candidates.map(c => c.spentCents) });
  }
  if (sameBasis && sameEnd && candidates.every(c => c.cashOnHandCents !== null)) {
    metrics.push({ field: "cashOnHandCents", valuesCents: candidates.map(c => c.cashOnHandCents!) });
  }
  const basis = !metrics.length ? "No shared reporting basis. Choose the same source and reporting window with the offices identified."
    : approximate ? "Same-cycle Transparency USA estimates only. Filing cutoffs are unknown and may differ. These figures cannot establish a difference over an identical period."
    : !sameStart ? "Only cash balances at the same date are comparable. Starting dates differ or are unavailable."
    : "The provider and reporting windows match.";
  return {
    candidates: structuredClone(candidates), comparable: metrics.length > 0, metrics,
    note: [basis, "Values follow the supplied ID order. Different offices and places can have different election contexts.", scope, donors].join(" "),
  };
}
