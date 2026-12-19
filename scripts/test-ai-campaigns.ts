import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { campaignCoverage, compareCandidates, searchCampaigns } from "../lib/ai/campaigns";
import { publicCampaigns } from "../lib/ai/campaign-sources";
import { records } from "../lib/financials/nevada-records";

const coverage = campaignCoverage();
const all = searchCampaigns();
assert.equal(all.records.length, 10);
assert.equal(all.total, coverage.reduce((count, area) => count + area.count, 0));
assert(all.truncated);
assert.equal(searchCampaigns({ limit: 1000 }).records.length, 20);
assert.equal(searchCampaigns({ jurisdiction: "Washoe County, Nevada" }).total, coverage.find(c => c.id === "washoe")?.count);
assert.equal(searchCampaigns({ jurisdiction: "unknown" }).total, 0);
for (const options of [{ query: "@!" }, { query: "a".repeat(101) }, { jurisdiction: "a".repeat(81) },
  { candidateId: "../private" }, { candidateId: "" }, { candidateId: "a".repeat(101) }]) {
  assert.equal(searchCampaigns(options).total, 0);
}

const districtTwo = searchCampaigns({ jurisdiction: "washoe", query: "Commissioner District 2 Q3 2026" });
assert(districtTwo.records.length >= 2);
assert(districtTwo.records.every(r => /\bDistrict 2\b/i.test(r.office ?? "")));

const swd = searchCampaigns({ query: "SWD investments", jurisdiction: "washoe" }).records.find(r => r.amended)!;
assert.equal(swd.name, "Wes Duncan");
assert.equal(swd.sourceKind, "nevada_sos");
assert.equal(swd.filedOn, "2026-10-09");
assert.equal(swd.raisedCents, 6563900);
assert.deepEqual(swd.donors.find(d => d.name === "SWD INVESTMENTS LLC"), {
  name: "SWD INVESTMENTS LLC", cents: 1_000_000, type: "Monetary", date: "2026-04-15", row: 10, entry: 1,
});
assert.match(swd.sourceUrl, /^https:\/\/www\.nvsos\.gov\//);
assert.deepEqual(searchCampaigns({ candidateId: swd.candidateId }).records, [swd]);
assert.equal(searchCampaigns({ jurisdiction: "carson", candidateId: swd.candidateId }).total, 0);
const q2 = searchCampaigns({ query: "Garcia Q2" }).records.find(r => r.sourceKind === "nevada_sos")!;
const q3 = searchCampaigns({ query: "Garcia Q3" }).records.find(r => r.sourceKind === "nevada_sos")!;
const ids = [swd.candidateId, q2.candidateId];
const paired = compareCandidates({ ids })!;
assert(paired.comparable);
assert.deepEqual(paired.candidates.map(r => r.candidateId), ids);
assert.deepEqual(paired.metrics.map(m => m.valuesCents), [[swd.raisedCents, q2.raisedCents], [swd.spentCents, q2.spentCents]]);
assert.deepEqual(compareCandidates({ ids: [swd.candidateId, q3.candidateId] })?.metrics, []);
for (const invalid of [[], [ids[0]], [ids[0], ids[0]], [...ids, "../private"], [...ids, ...ids, ...ids]]) {
  assert.equal(compareCandidates({ ids: invalid }), null);
}

// Check current directory release without pinning candidate names or dollar amounts.
const directory = JSON.parse(readFileSync("data/generated/nevada-financial-coverage.json", "utf8"));
const rows = publicCampaigns(directory, records);
assert.equal(rows.length, all.total);
assert.equal(new Set(rows.map(r => r.candidateId)).size, rows.length);
assert.equal(new Set(rows.map(r => r.sourceUrl)).size, rows.length);
assert.equal(rows.filter(r => r.sourceKind === "nevada_sos").length, records.reports.length);
assert.doesNotMatch(JSON.stringify(rows), /personalFinancialDisclosure|aggregateSourceUrl|cycleHistory|primarySourceId|privateNotes|@|file:/i);
for (const row of rows) {
  assert(Number.isSafeInteger(row.raisedCents) && Number.isSafeInteger(row.spentCents));
  assert(row.donors.every(d => Number.isSafeInteger(d.cents) && d.cents > 0));
  assert.match(row.url, /^https:\/\/www\.directyourdemocracy\.com\/(?:candidates|officials|records)/);
  assert.match(row.sourceUrl, /^https:\/\/www\.(?:fec\.gov|transparencyusa\.org|nvsos\.gov)\//);
}
const first = rows.find(r => r.sourceKind === "transparency_usa" && r.periodEnd === null)!;
const other = rows.find(r => r.sourceKind === first.sourceKind && r.cycle === first.cycle && !r.periodEnd && r.jurisdiction !== first.jurisdiction)!;
const cycle = compareCandidates({ ids: [other.candidateId, first.candidateId] })!;
assert(cycle.comparable);
assert.match(cycle.note, /cutoffs are unknown/);
assert.deepEqual(cycle.metrics[0].valuesCents, [other.raisedCents, first.raisedCents]);
assert(!compareCandidates({ ids: [first.candidateId, swd.candidateId] })?.comparable);

// Exercise future release shapes without writing to the release or a database.
const snapshot = {
  sourceKind: "transparency_usa" as const, sourceUrl: "https://www.transparencyusa.org/nv/candidate/test?cycle=2030-election-cycle",
  sourceCheckedAt: null, cycleYear: 2030, periodStart: "2029-01-01", periodEnd: null, totalRaised: 123.45,
  totalSpent: 0, cashOnHand: null, topContributors: [{ type: "ENTITY", name: "Example LLC", amount: 100, address: "privateNotes" }],
};
const finance = { status: "derived_totals", matchConfidence: 1, snapshot, topContributors: [{ name: "privateNotes" }] };
const row = { entityType: "candidate" as const, entityId: "example", name: "Example", jurisdiction: "New County, Nevada",
  office: "Mayor", electionYear: 2030, campaignFinance: finance, personalFinancialDisclosure: "privateNotes" };
const empty = { asOf: "2030-01-01", reports: [], gifts: [] };
const sample = publicCampaigns({ records: [row, row] }, empty);
assert.equal(sample.length, 1);
assert.equal(sample[0].jurisdiction, "new-county");
assert.equal(sample[0].raisedCents, 12345);
assert.equal(sample[0].donors.length, 1);
assert.doesNotMatch(JSON.stringify(sample), /privateNotes/);
assert.deepEqual(publicCampaigns({ records: [row, { ...row, office: "Another office" }] }, empty), []);
for (const bad of [{ ...finance, matchConfidence: 0.92 }, { ...finance, status: "source_registered" },
  { ...finance, snapshot: { ...snapshot, sourceUrl: snapshot.sourceUrl + "&token=unsafe" } },
  { ...finance, snapshot: { ...snapshot, cycleYear: 2032 } }, { ...finance, snapshot: { ...snapshot, totalSpent: NaN } }]) {
  assert.deepEqual(publicCampaigns({ records: [{ ...row, campaignFinance: bad }] }, empty), []);
}
console.log("Public campaign tests passed for %d observations in %d jurisdiction groups.", rows.length, coverage.length);
