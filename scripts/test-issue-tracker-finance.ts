import assert from "node:assert/strict";
import { readRuntime } from "../lib/financials/nevada-records";
import { reviewedCases, timelineAreas } from "../lib/financials/timelines";
import { topics } from "../lib/issue-tracker/topics";
import { financialRecords } from "../lib/issue-tracker/finance";

const records = (communityId: string, ...caseIds: string[]) => financialRecords({ communityId, caseIds });
const city = "carson-city";
const county = "washoe-county";
const unavailable = { cases: [], available: false };
assert.deepEqual(records(city), { cases: [], available: true });
assert.deepEqual(records("unregistered"), unavailable);
assert.deepEqual(records("reno", "axon"), unavailable);
assert.deepEqual(records(city, "axon"), unavailable);
assert.deepEqual(records(county, "solenis"), unavailable);
assert.deepEqual(records(county, "Axon Enterprise"), unavailable);
assert.deepEqual(records(city, "ebay"), unavailable);

const runtime = readRuntime() ?? readRuntime("data/seed/nevada-checkbook-review.json");
for (const area of timelineAreas) {
  const list = reviewedCases(area, runtime);
  // Compare the entire public record, including every source and caveat.
  assert.deepEqual(records(area.communityId, ...list.map(item => item.id)), { cases: list, available: true });
}

const covered = new Set<string>();
for (const topic of topics) {
  const { cases, available } = financialRecords(topic);
  if (topic.caseIds.length) assert.ok(available, topic.id);
  assert.deepEqual(cases.map(item => item.id), topic.caseIds, topic.id);
  for (const item of cases) covered.add(topic.communityId + "/" + item.id);
}
for (const area of timelineAreas.filter(area => [county, city].includes(area.communityId))) {
  for (const item of reviewedCases(area, runtime)) {
    assert.ok(covered.has(area.communityId + "/" + item.id), "Unmapped reviewed case " + item.id);
  }
}
assert.deepEqual(financialRecords(topics.find(topic => topic.id === "carson-data-centers")!).cases, []);

const { cases: [axon] } = records(county, "axon");
assert.deepEqual(records(county, "axon", "axon", "missing"), { cases: [axon], available: false });
assert.equal(axon.events.find(e => e.kind === "vote")?.day, "2024-11-19");
const offsets = axon.events.filter(e => e.kind === "payment");
assert.deepEqual(offsets.map(e => [e.status, e.cents]), [["conflict", 1484554], ["conflict", -1484554]]);
assert.equal(axon.events.filter(e => e.kind === "invoice").length, 2);
assert.equal(axon.events.some(e => e.kind === "contribution"), false);

const { cases: [casino, chemicals] } = records(city, "casino-fandango", "solenis");
const gift = casino.events.find(e => e.kind === "contribution")!;
assert.equal(gift.day, null);
assert.equal(gift.status, "possible");
assert.equal(gift.recipient, "Lori Bagwell");
assert.ok(casino.events.filter(e => e.kind === "vote").every(e => e.cents === undefined));
assert.equal(chemicals.events.find(e => e.kind === "vote")?.status, "conflict");
assert.equal(chemicals.events.find(e => e.kind === "contract")?.cents, undefined);

const { cases: [roads] } = records(county, "snc");
assert.ok(roads.events.some(e => e.kind === "contribution" && e.status === "documented"));
assert.ok(roads.events.some(e => e.kind === "contract"));
assert.ok(roads.events.some(e => e.kind === "vote"));
assert.ok(roads.events.some(e => e.kind === "payment" && e.status === "possible"));
assert.match(roads.summary, /do not show Killoran participating/);

// New reviewed areas use the same adapter. Duplicate case IDs are ambiguous.
const fixture = { ...timelineAreas[0], id: "fixture", communityId: "fixture", cases: [roads] };
timelineAreas.push(fixture);
try {
  assert.deepEqual(records("fixture", roads.id), { cases: [roads], available: true });
  fixture.cases.push(roads);
  assert.deepEqual(records("fixture", roads.id), unavailable);
} finally {
  timelineAreas.pop();
}
console.log("Issue finance passed for exact jurisdiction, source preservation, uncertain dates, conflicting amounts and new areas.");
