import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareFunding, stateReceipts } from "../lib/financials/campaign-funding";
import records from "../data/seed/nevada-records-dec-2026.json";

const individual = { name: "First Example", type: "INDIVIDUAL", amount: 125.25 };
const pac = { name: "Example PAC", type: "ENTITY", amount: 125.25 };
const company = { name: "Example Industries LLC", type: "ENTITY", amount: 50 };
function testProfile(name: string, entries = [pac, individual, company], year = 2026) {
  return {
    name, office: "County Clerk", jurisdiction: "Washoe County", entityType: "candidate", electionYear: year,
    campaignFinance: {
      status: "derived_totals", matchConfidence: 1, topContributors: [{ ...individual, amount: 80000 }],
      snapshot: {
        sourceKind: "transparency_usa", cycleYear: year, periodStart: (year - 1) + "-01-01",
        sourceUrl: "https://www.transparencyusa.org/nv/candidate/" + name + "?cycle=" + year + "-election-cycle",
        totalRaised: 15000, topContributors: entries,
      },
    },
  };
}

const first = testProfile("fixture-a");
const second = testProfile("fixture-b", [individual, { ...pac, amount: 205 }, { ...company, name: "Example Industries, LLC" }]);
const coalesced = compareFunding([
  { ...first, entityType: "official" }, first, second,
  { ...testProfile("federal"), office: "United States Senate" },
  { ...testProfile("university"), office: "President of the University of Nevada, Reno" },
  testProfile("old", [individual], 2024),
  testProfile("repeated", [individual, individual]),
  { ...first, jurisdiction: "Nevada" },
]);
assert.equal(coalesced.profiles.length, 2);
assert.equal(coalesced.profiles.some(r => r.official), false);
const profile = coalesced.profiles.find(r => r.name === first.name)!;
assert.equal(profile.total, 30050); // Integer cents from the listed amounts, never cycle-wide totals.
assert.equal(profile.top.length, 2);
assert.equal(profile.groupCents, 12525);
assert.equal(coalesced.repeated.length, 2); // Keep punctuation variants distinct.
assert.deepEqual(coalesced.repeated.map(d => [d.name, d.category, d.total]), [
  ["Example PAC", "PAC", 33025], ["First Example", "Individual", 25050],
]);
const allYears = testProfile("multi");
allYears.campaignFinance.snapshot.sourceUrl = allYears.campaignFinance.snapshot.sourceUrl.replace("2026-election-cycle", "2017-to-now");
assert.equal(compareFunding([allYears, testProfile("missing", []), testProfile("negative", [{ ...individual, amount: -5 }])]).profiles.length, 0);
assert.equal(compareFunding([first, testProfile(first.name, [individual])]).profiles.length, 0); // Contradictory copies.
const bad = testProfile("bad");
bad.campaignFinance.snapshot.sourceUrl = "https://example.org/redirect";
assert.equal(compareFunding([bad, { ...first, jurisdiction: "Nevada" }]).profiles.length, 0);

const url = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=";
const report = { ...records.reports[0], candidate: "Example Candidate", office: "County Clerk", scope: "Washoe", amended: false,
  period: "Jan to Mar 2026 (Report 1)", url: url + "old" };
const receipt = { ...records.gifts[0], name: company.name, cents: 10000, date: "2026-03-10", type: "Monetary" };
const selected = stateReceipts({
  through: "2026-09-30",
  reports: [report, { ...report, amended: true, url: url + "new" }, { ...report, scope: "Unspecified" }, { ...report, period: "2025 (Annual)" }],
  gifts: [
    ...[0, 1, 1, 2, 3].map(report => ({ ...receipt, report })),
    { ...receipt, report: 1, type: "In-kind" },
    { ...receipt, report: 1, date: "2026-12-20", row: 7 },
  ],
});
assert.equal(selected.forms, 1);
assert.equal(selected.receipts.length, 2);
assert.ok(selected.receipts.every(r => r.filing.amended && r.filing.url === url + "new"));
assert.deepEqual(selected.receipts.map(r => r.type).sort(), ["In-kind", "Monetary"]);

const actual = stateReceipts(records);
assert.ok(actual.forms && actual.receipts.length);
assert.equal(actual.receipts.length, new Set(actual.receipts.map(g => g.id)).size);
const visible = compareFunding(JSON.parse(readFileSync("data/generated/nevada-financial-coverage.json", "utf8")).records);
assert.equal(visible.profiles.length, new Set(visible.profiles.map(p => p.source)).size);
assert.ok(visible.profiles.length);
console.log("Campaign funding checks passed. Compared", visible.profiles.length, "unique contributor lists and separately checked", actual.receipts.length, "state filing entries.");
