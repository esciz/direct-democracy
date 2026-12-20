import { supportsNevadaAggregate } from "./authority";
import type publicRecords from "../../data/seed/nevada-records-dec-2026.json";

type Category = "Individual" | "Business" | "PAC" | "Union" | "Association" | "Other entity";
type Entry = { name: string; cents: number; category: Category };
export type Recipient = {
  name: string; office: string; jurisdiction: string; official: boolean;
  source: string; cycle: number; checked: string | null;
  entries: Entry[]; total: number; top: Entry[]; groupCents: number;
};
type PublicCoverage = {
  entityType?: string; name?: string; office?: string; jurisdiction?: string; electionYear?: number;
  campaignFinance?: {
    status?: string; matchConfidence?: number;
    snapshot?: {
      sourceKind?: string; sourceUrl?: string; sourceCheckedAt?: string | null;
      cycleYear?: number; periodStart?: string; topContributors?: { type?: string; name?: string; amount?: number }[];
    } | null;
  };
};

// Use only the directory's type and explicit words in the published label.
// Sector, membership, ownership and related names are deliberately unresolved.
function category(name: string, type: string): Category | null {
  if (type === "INDIVIDUAL") return "Individual";
  if (type !== "ENTITY") return null;
  if (/\b(?:PAC|political action committee)\b/i.test(name)) return "PAC";
  if (/\bunion\b/i.test(name)) return "Union";
  if (/\bassociation\b/i.test(name)) return "Association";
  if (/\b(?:LLC|PLLC|Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|LP|LLP)\b/i.test(name)) return "Business";
  return "Other entity";
}

function project(row: PublicCoverage): Recipient | null {
  const finance = row.campaignFinance;
  const s = finance?.snapshot;
  const cycle = s?.cycleYear;
  if (!row.name || !row.office || !supportsNevadaAggregate(row.office) || !row.jurisdiction || !["candidate", "official"].includes(row.entityType ?? "")
    || !/^(Washoe County|Reno|Sparks|Carson City|Carson City School District)(, Nevada)?$/.test(row.jurisdiction)
    || finance?.status !== "derived_totals" || finance?.matchConfidence !== 1 || s?.sourceKind !== "transparency_usa"
    || !cycle || !Number.isInteger(cycle) || cycle !== row.electionYear || s.periodStart !== (cycle - 1) + "-01-01"
    || !s.sourceUrl || !/^https:\/\/www\.transparencyusa\.org\/nv\/candidate\/[a-z0-9-]+\?cycle=\d{4}-election-cycle$/i.test(s.sourceUrl)
    || !s.sourceUrl.endsWith("cycle=" + cycle + "-election-cycle")
    || !Array.isArray(s.topContributors) || !s.topContributors.length || s.topContributors.length > 10) return null;

  const entries: Entry[] = [];
  for (const item of s.topContributors) {
    const name = item.name?.trim();
    const kind = name && category(name, item.type ?? "");
    const raw = typeof item.amount === "number" ? item.amount * 100 : NaN;
    const cents = Math.round(raw);
    // A repeated row is ambiguous in an already-aggregated top list. Withhold the list.
    if (!name || !kind || !Number.isSafeInteger(cents) || cents <= 0 || Math.abs(raw - cents) > 0.0001 ||
        entries.some(e => e.name === name)) return null;
    entries.push({ name, cents, category: kind });
  }
  entries.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  return {
    name: row.name, office: row.office, jurisdiction: row.jurisdiction.replace(/, Nevada$/, ""),
    official: row.entityType === "official", source: s.sourceUrl, cycle, checked: s.sourceCheckedAt?.slice(0, 10) ?? null,
    entries, total: entries.reduce((n, e) => n + e.cents, 0),
    top: entries.filter(e => e.cents === entries[0].cents),
    groupCents: entries.reduce((n, e) => n + (["PAC", "Union", "Association"].includes(e.category) ? e.cents : 0), 0),
  };
}

export function compareFunding(rows: PublicCoverage[]) {
  // Candidate and incumbent pages can point to the very same source table.
  const byUrl = new Map<string, Recipient | null>();
  for (const row of rows) {
    const profile = row && project(row);
    if (!profile) continue;
    const old = byUrl.get(profile.source);
    if (old === null) continue;
    if (old && (old.name !== profile.name || JSON.stringify(old.entries) !== JSON.stringify(profile.entries))) {
      byUrl.set(profile.source, null);
    } else if (!old || old.official && !profile.official) byUrl.set(profile.source, profile);
  }
  const available = [...byUrl.values()].filter((r): r is Recipient => r !== null);
  const cycle = available.reduce((year, profile) => Math.max(year, profile.cycle), 0);
  const profiles = available.filter(r => r.cycle === cycle)
    .sort((a, b) => b.top[0].cents - a.top[0].cents || a.name.localeCompare(b.name));
  const index = new Map<string, { name: string; category: Category; total: number; recipients: { profile: Recipient; cents: number }[] }>();
  for (const profile of profiles) for (const entry of profile.entries) {
    const key = JSON.stringify([entry.name, entry.category]);
    const hit = index.get(key) ?? { name: entry.name, category: entry.category, total: 0, recipients: [] };
    hit.recipients.push({ profile, cents: entry.cents });
    hit.total += entry.cents;
    index.set(key, hit);
  }
  const repeated = [...index.values()].filter(hit => new Set(hit.recipients.map(r => r.profile.name)).size > 1)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { cycle, profiles, repeated };
}

type Records = Pick<typeof publicRecords, "through" | "reports" | "gifts">;
export function stateReceipts({ through, reports, gifts }: Records) {
  // The public review selects the filing version for each quarter. Never add annual
  // reports, superseded versions or filings for a different/unspecified office.
  const year = through.slice(0, 4);
  const periods = ["Jan to Mar", "Apr to Jun", "Jul to Sep", "Oct to Dec"];
  const forms = new Map<string, typeof reports>();
  for (const r of reports) {
    if (r.scope !== "Washoe" || !periods.some((p, i) => r.period === p + " " + year + " (Report " + (i + 1) + ")")) continue;
    const id = JSON.stringify([r.candidate, r.office, r.period]);
    const versions = forms.get(id) ?? [];
    if (!versions.some(v => v.url === r.url)) versions.push(r);
    forms.set(id, versions);
  }
  const selected = new Set([...forms.values()].flatMap(versions => {
    const amendments = versions.filter(r => r.amended);
    return versions.length === 1 ? versions : amendments.length === 1 ? amendments : [];
  }));
  const seen = new Set<string>();
  const receipts = gifts.flatMap(g => {
    const r = reports[g.report];
    if (!r || !selected.has(r) || !(g.type === "Monetary" || g.type === "In-kind") ||
        !Number.isSafeInteger(g.cents) || g.cents <= 0 || !g.date.startsWith(year + "-") || g.date > through ||
        !/^https:\/\/www\.nvsos\.gov\/SOSCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?/i.test(r.url)) return [];
    const id = JSON.stringify([r.url, g.type, g.row, g.entry]);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ ...g, filing: r, id }];
  }).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  return { year, through, receipts, forms: selected.size };
}
