// Local integration check against an existing coverage audit. Supply an empty
// cookie jar in this CLI process so no live user session or account is needed.
const assert = require("node:assert/strict");
const { installNextServerCliBoundary } = require("./lib/register-next-server-cli.ts");
const boundary = installNextServerCliBoundary();
const headers = require("next/headers");
const audit = require("../data/generated/carson-meeting-coverage-audit.json");
const prior = require.cache[require.resolve("next/headers")].exports;
require.cache[require.resolve("next/headers")].exports = { ...headers, cookies: async () => ({ get: () => undefined }) };
const { getAllCivicEventsForUser, getCivicEventsForBrowse, getCivicEventById } = require("../lib/events/civic-events.ts");

async function check() {
  const user = { id: "carson-preview", jurisdictionName: "Carson City, NV" };
  const ids = new Set(audit.meetings.map(m => m.id));
  const events = new Map((await getAllCivicEventsForUser(user)).filter(e => ids.has(e.id)).map(e => [e.id, e]));
  const results = await getCivicEventsForBrowse(user, { dateFrom: audit.since, dateTo: audit.through });
  const shown = new Map(results.filter(e => ids.has(e.id)).map(e => [e.id, e]));
  assert.equal(events.size, ids.size, "Some source events are missing");
  assert.equal(shown.size, audit.browseListings, "Browse count differs from the coverage audit");
  for (const { primaryId, secondaryId, kind, timeNote } of audit.listingMatches) {
    const main = shown.get(primaryId), other = events.get(secondaryId);
    assert(main && other && !shown.has(secondaryId), "Missing primary or unexpected duplicate " + primaryId);
    assert.equal(main.companionRecordId, secondaryId);
    assert.equal(other.listedWithId, primaryId);
    assert(main.agendaUrl && main.packetUrl, "Missing meeting materials " + primaryId);
    if (kind === "recordings") assert(main.additionalVideoUrl && main.videoUrl && main.additionalVideoUrl !== main.videoUrl);
    if (timeNote) assert.equal(main.meetingTimeNote, timeNote);
  }
  const pairs = audit.listings.filter(l => l.proceedings.allBodies && l.proceedings.records.length === 2);
  const references = require("node:fs").existsSync("data/generated/carson-fiscal-pages.json")
    ? require("../data/generated/carson-fiscal-pages.json") : [];
  for (const ref of references) {
    const event = shown.get(ref.meetingId);
    assert.equal(event.packetUrl, ref.url);
    const published = event.fiscalPages?.find(p => p.id === ref.id && p.agendaHash === ref.agendaHash);
    assert.equal(published?.page, ref.page, ref.id);
    assert.deepEqual(published.related, ref.related);
  }
  for (const pair of pairs) {
    const event = shown.get(pair.id);
    const { eventMinutesLinks, getEventMinutesStatus } = require("../lib/events/lifecycle.ts");
    assert.equal(getEventMinutesStatus(event).label, "Minutes by board");
    const links = eventMinutesLinks(event);
    assert.equal(links.length, 2);
    for (const doc of pair.proceedings.records) {
      const link = links.find(l => l.href === doc.url);
      assert(link?.label.startsWith(doc.body), "Incorrect board " + doc.url);
      assert.equal(link.label.includes("Check approval"), Boolean(doc.conflict));
    }
  }
  if (audit.listingMatches.length) {
    const { secondaryId } = audit.listingMatches[0];
    assert.equal((await getCivicEventById(user, secondaryId))?.id, secondaryId);
  }
  console.log({ sourceRecords: events.size, browseResults: shown.size, matched: audit.listingMatches.length, dualMinutes: pairs.length, fiscalPages: references.length });
}
check().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  require.cache[require.resolve("next/headers")].exports = prior;
  boundary.deregister();
});
