/** Offline checks against the public projection. Run with node --import tsx scripts/test-ai-records.ts. */
import assert from "node:assert/strict";
import { coverage, getRecord, searchRecords } from "../lib/ai/records";
import { readRuntime } from "../lib/financials/nevada-records";
import { reviewedCases, timelineAreas, timelineUrl } from "../lib/financials/timelines";
import type { TimelineEvent } from "../lib/financials/timeline-types";

const site = "https://www.directyourdemocracy.com";
const runtime = readRuntime() ?? readRuntime("data/seed/nevada-checkbook-review.json");
const areas = coverage();
const details = new Set<string>();
let events = 0;

for (const area of timelineAreas) {
  const cases = reviewedCases(area, runtime);
  assert.deepEqual(areas.find(row => row.id === area.id), {
    id: area.id, name: area.name, communityId: area.communityId, count: cases.length, url: site + timelineUrl(area),
  });
  for (const filter of [area.name.toUpperCase(), area.id, area.communityId, area.countyId]) {
    const rows = searchRecords({ jurisdiction: filter, limit: 20 });
    assert.equal(rows.length, Math.min(cases.length, 20));
    assert(rows.every(row => row.jurisdiction === area.id && !("events" in row)));
  }
  for (const item of cases) {
    const id = area.id + ":" + item.id;
    const record = getRecord(id);
    assert(record && !details.has(record.id));
    details.add(record.id);
    assert.equal(record.url, site + timelineUrl(area, item.id) + "#timeline-case");
    assert.equal(record.summary, item.summary);
    assert.deepEqual(record.gaps, item.gaps);
    assert.equal(record.eventCount, item.events.length);
    assert.equal(record.truncated, item.events.length > 32);
    assert(record.events.length <= 32);
    for (const event of record.events) {
      const sourceEvent = item.events.find(e => e.day === event.day && e.label === event.label &&
        e.status === event.status && e.reference === event.reference && e.cents === event.cents);
      assert(sourceEvent);
      assert.equal(event.description, sourceEvent.description);
      assert(event.sources.length > 0 && event.sources.length <= 4);
      for (const src of event.sources) {
        const url = new URL(src.url);
        assert.equal(url.protocol, "https:");
        assert(!url.username && !url.password);
        assert(sourceEvent.sources.some(s => s.label === src.label && s.url === src.url));
      }
      events++;
    }
    assert.doesNotMatch(JSON.stringify(record), /\.local\/|data\/private|review-only|fingerprint|cached_path|privateNotes/i);
  }
}

assert.equal(searchRecords().length, Math.min(10, details.size));
assert.equal(searchRecords({ limit: 1 }).length, 1);
assert.equal(searchRecords({ query: "fandango", jurisdiction: "Carson City" })[0]?.id, "carson:casino-fandango");
assert.equal(searchRecords({ query: "fandango", jurisdiction: "washoe" }).length, 0);
assert(searchRecords({ query: "Garcia", jurisdiction: "washoe-county" }).some(c => c.id === "washoe:lepori"));
assert(getRecord("carson:casino-fandango")?.events.some(e => e.kind === "contribution" && e.day === null && e.status === "possible"));
assert(getRecord("carson:solenis")?.events.some(e => e.status === "conflict"));
assert.equal(searchRecords({ query: "Carmine Street work" })[0]?.id, "carson:lumos");
for (const query of ["campaign donors", "vendor contributions"]) {
  assert.deepEqual(searchRecords({ query }), searchRecords({ query: "contribution" }));
}
assert.equal(searchRecords({ jurisdiction: "unknown" }).length, 0);
assert.equal(searchRecords({ jurisdiction: "carson".padEnd(81) }).length, 0);
assert.equal(searchRecords({ query: "fandango".padEnd(101) }).length, 0);
assert.equal(searchRecords({ query: "***" }).length, 0);
for (const id of ["", "carson", "carson:missing", "unknown:axon", "washoe:../private", "carson:axon:other",
  "__proto__", "https://example.org", "washoe:" + "a".repeat(100)]) assert.equal(getRecord(id), null);

// A process-local future area exercises bounds and field allowlisting without
// creating any seed or runtime files.
const payment: TimelineEvent = {
  day: "2026-01-01", kind: "payment", status: "possible", label: "Posting", description: "Candidate match",
  sources: [
    { label: "Bad host", url: "https://www.nvsos.gov.example.org/docs" },
    { label: "Unsafe protocol", url: "http://www.nvsos.gov/docs" },
    { label: "Private parameter", url: "https://www.nvsos.gov/docs?token=not-for-publication" },
    { label: "Bad scheme", url: "file:///private/notes" },
    { label: "Checkbook", url: "https://carsoncity.spending.socrata.com/api/ledger.csv" },
  ],
};
const testCases = Array.from({ length: 25 }, (_, index) => ({
  id: "example-" + index, company: "Example", title: "Example", ref: "Reference", summary: "Overview",
  gaps: ["Unresolved"], archive: "/admin", privateNotes: "not-for-publication",
  events: [
    ...Array.from({ length: 40 }, (_, i) => ({ ...payment, reference: String(i), privateNotes: "not-for-publication" })),
    { ...payment, kind: "vote" as const, day: null, status: "conflict" as const },
  ],
}));
timelineAreas.push({ id: "fixture", name: "Fixture", communityId: "fixture", countyId: "fixture",
  bodyIds: ["example"], scope: "test", jurisdictions: ["Fixture"], cases: testCases });
try {
  assert.equal(searchRecords({ jurisdiction: "fixture", limit: 1000 }).length, 20);
  const result = getRecord("fixture:example-0")!;
  assert.equal(result.eventCount, 41);
  assert(result.truncated && result.events.length === 32);
  assert.equal(result.events.at(-1)?.kind, "vote");
  assert(result.events.every(e => e.sources.length === 1 && e.sources[0].label === "Checkbook"));
  assert.doesNotMatch(JSON.stringify(result), /not-for-publication|privateNotes|\/admin|file:/);
} finally {
  timelineAreas.pop();
}
console.log("Public timeline checks passed for %d jurisdictions, %d cases and %d visible events.", areas.length, details.size, events);
