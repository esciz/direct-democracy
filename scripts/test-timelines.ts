import assert from "node:assert/strict";
import { releaseArtifactAllowed, workerArtifactAllowed } from "../lib/dataops/artifact-policy";
import { areaForCommunity, chronological, findCases, reviewedCases, timelineAreas, timelineUrl, timingNote } from "../lib/financials/timelines";
import { readRuntime, records, sum } from "../lib/financials/nevada-records";
import type { TimelineEvent } from "../lib/financials/timeline-types";

const queue = "data/generated/nevada-financial-timeline-review-queue.json";
assert.ok(workerArtifactAllowed(queue) && !releaseArtifactAllowed(queue));
assert.equal(areaForCommunity("reno")?.id, "washoe");
assert.equal(areaForCommunity("carson-city-county")?.id, "carson");
assert.equal(areaForCommunity("unknown-place"), undefined);
assert.equal(new Set(timelineAreas.map(a => a.id)).size, timelineAreas.length);
assert.equal(new Set(timelineAreas.map(a => a.communityId)).size, timelineAreas.length);
const live = process.argv.includes("--runtime") ? readRuntime() : null;
const kinds = ["contribution", "vote", "contract", "invoice", "payment"];
for (const area of timelineAreas) {
  assert.match(area.id, /^[a-z][a-z0-9-]{0,60}$/);
  assert.ok(area.bodyIds.length && area.jurisdictions.length && area.scope);
  const list = reviewedCases(area, live);
  assert.equal(new Set(list.map(c => c.id)).size, list.length);
  for (const c of list) {
    assert.match(c.id, /^[a-z0-9-]+$/);
    assert.match(c.archive, /^\/[a-z][^\\]*$/);
    assert.ok(c.company && c.title && c.summary && c.ref && c.events.length);
    let last = "";
    const seen = new Set<string>();
    for (const e of c.events) {
      assert.ok(kinds.includes(e.kind) && e.label && e.description && e.sources.length);
      assert.ok(["documented", "conflict", "pending", "possible"].includes(e.status));
      assert.doesNotMatch(JSON.stringify(e), /undefined|\.local\/|review-only|\bNaN\b/);
      if (e.day) assert.equal(new Date(e.day).toISOString().slice(0, 10), e.day);
      assert.ok((e.day ?? "~") >= last);
      last = e.day ?? "~";
      if (e.cents !== undefined) assert.ok(Number.isSafeInteger(e.cents));
      if (e.kind === "contribution") assert.ok(e.recipient && e.cents && e.cents > 0);
      for (const s of e.sources) {
        assert.ok(s.label && new URL(s.url).protocol === "https:");
        assert.doesNotMatch(s.url, /localhost|127\.0\.0\.1|@/);
      }
      const key = JSON.stringify(e);
      assert.ok(!seen.has(key), "duplicate event " + c.id);
      seen.add(key);
    }
  }
}

const washoe = areaForCommunity("washoe-county")!;
const county = reviewedCases(washoe, null);
const city = reviewedCases(areaForCommunity("carson-city")!, null);
const casino = city.find(c => c.id === "casino-fandango")!;
assert.ok(casino.events.some(e => e.kind === "contribution" && e.cents === 250000));
assert.ok(casino.events.some(e => e.kind === "payment" && e.cents === 447300));
assert.ok(casino.events.some(e => e.kind === "vote" && e.day === "2025-11-20"));
for (const project of records.payments) {
  const matches = city.filter(c => c.events.some(e => e.kind === "payment" && e.reference?.includes(project.evidence[0].doc)));
  assert.equal(matches.length, 1, project.project);
  assert.equal(sum(matches[0].events.filter(e => e.kind === "payment").map(e => ({ cents: e.cents! }))), project.paid);
}
const plenium = county.find(c => c.id === "plenium")!;
const donation = plenium.events.find(e => e.recipient === "Mariluz Garcia")!;
assert.equal(donation.day, "2026-08-28");
assert.equal(timingNote(donation, plenium.events), "199 days after the board vote");
const vote = plenium.events.find(e => e.kind === "vote")!;
assert.equal(timingNote({ ...donation, day: null }, plenium.events), null);
assert.equal(timingNote(donation, [vote, vote]), null);
assert.match(timingNote({ ...donation, day: vote.day }, [vote])!, /Order unknown/);
assert.equal(timingNote({ ...donation, status: "possible" }, [vote]), null);
assert.deepEqual(chronological([{ ...donation, day: null }, donation, vote]).map(e => e.day), [vote.day, donation.day, null]);
assert.equal(findCases(county, "Plenium 26-0113")[0].id, plenium.id);
assert.equal(findCases(county, "INUS359703")[0].id, "axon");
assert.equal(findCases(city, "Plenium").length, 0);
assert.equal(new URL(timelineUrl(washoe, "axon", "A&B"), "https://example.com").searchParams.get("q"), "A&B");
const payments = (events: TimelineEvent[]) => events.filter(e => e.kind === "payment").reduce((n,e) => n + e.cents!, 0);
assert.equal(payments(county.find(c => c.id === "axon")!.events), 0);
assert.equal(payments(plenium.events), 1754706613);
assert.ok(plenium.events.filter(e => e.kind === "payment").every(e => e.status === "possible"));
const runtime = readRuntime("data/seed/nevada-checkbook-review.json")!;
runtime.washoe.status = "verified";
runtime.washoe.data!.added["26-0113"] = [{ day: "2026-12-17", doc: "444442", cents: 1200, fingerprint: "0".repeat(64) }];
const updated = () => reviewedCases(washoe, runtime).find(c => c.id === "plenium")!;
assert.equal(payments(updated().events), payments(plenium.events) + 1200);
for (const status of ["held", "replayed"] as const) {
  runtime.washoe.status = status;
  assert.deepEqual(updated(), plenium);
}
// A third area can publish reviewed events using the registry alone.
const extra = { ...washoe, id: "fixture", cases: [{ ...plenium, id: "reviewed", events: [donation, vote] }] };
assert.deepEqual(reviewedCases(extra, runtime)[0].events, [vote, donation]);
console.log("Timeline coverage, links, ordering, payment grouping and review boundaries passed.");
