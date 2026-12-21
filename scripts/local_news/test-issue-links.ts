import assert from "node:assert/strict";
import { historyPath, mergeHistory, validHistory } from "../../lib/issue-tracker/history";
import { matchesTopic, topicById, topicForCase, topicHref, topics, topicsFor } from "../../lib/issue-tracker/topics";
import { type Edition, type Headline } from "../../lib/news/coverage";
import { type NewsRegion, requireRegion } from "../../lib/news/regions";

const carson = requireRegion("carson-city");
const washoe = requireRegion("washoe-county");
const checkedAt = "2026-12-21T04:00:00Z";
const now = Date.parse(checkedAt);
const edition = (region: NewsRegion, ...stories: Headline[]): Edition => ({
  checkedAt, sources: region.sources.map(source => source.url), stories,
});
const clip: Headline = {
  sourceUrl: "https://thisisreno.com/2026/12/fixture-contract/",
  title: "Example hearing on Axon equipment", publishedAt: "2026-12-20T22:15:00Z",
  category: "Government", excerpt: "Private text for the editor.",
};

assert.equal(new Set(topics.map(t => t.id)).size, topics.length);
const cases = new Set<string>();
for (const topic of topics) {
  assert.match(topic.id, /^[a-z0-9-]+$/);
  assert.equal(topicById(topic.id), topic);
  assert.equal(requireRegion(topic.communityId).communityId, topic.communityId);
  assert.equal(topicHref(topic), "/issues/tracker/" + topic.id + "?communityId=" + topic.communityId);
  assert.ok(topic.terms.length && topic.terms.every(term => term.trim() && matchesTopic(topic, term)));
  for (const id of topic.caseIds) {
    const key = topic.communityId + "/" + id;
    assert.ok(!cases.has(key), "A case should resolve to one tracker per jurisdiction");
    cases.add(key);
    assert.equal(topicForCase(topic.communityId, id), topic);
  }
}

const surveillance = topicById("washoe-surveillance")!;
assert.equal(topicForCase(washoe.communityId, "axon"), surveillance);
assert.equal(topicForCase(carson.communityId, "axon"), undefined);
assert.equal(topicForCase(washoe.communityId, "Axon equipment"), undefined);
assert.deepEqual(topicsFor(carson.communityId, clip.title), []);
assert.deepEqual(topicsFor(washoe.communityId, "Body-worn cameras, item 24-0783."), [surveillance]);
assert.ok(matchesTopic(surveillance, "See docket 24-0783."));
for (const text of ["Saxon", "Axons", "124-0783", "24-07830", "24-0783-A", "ID24-0783",
  "24/0783", "24-0783/2", "24 0783", "24-0783.50", "$24-0783"]) {
  assert.ok(!matchesTopic(surveillance, text), text);
}
for (const [reference, id] of [["MPR-2026-0075", "carson-data-centers"], ["CI100-00252376", "carson-software"]]) {
  assert.deepEqual(topicsFor(carson.communityId, "See " + reference.toLowerCase() + "."), [topicById(id)]);
  for (const altered of [reference + "0", reference + "-A", reference + "-001", reference + "/3", "X" + reference]) {
    assert.deepEqual(topicsFor(carson.communityId, altered), [], altered);
  }
}

// Pacific publication day is December 20, even when the UTC stamp says December 21.
const cityClip: Headline = { ...clip, title: "Example data center discussion", publishedAt: "2026-12-21T02:00:00Z",
  sourceUrl: "https://www.carsonnow.org/12/20/2026/example-proposal" };
assert.equal(mergeHistory(null, edition(carson, cityClip), carson, now).stories.length, 1);
const input = edition(washoe, clip);
const first = mergeHistory(null, input, washoe, now);
const [citation] = first.stories;
assert.equal(first.stories.length, 1);
assert.deepEqual(Object.keys(citation).sort(), ["category", "publishedAt", "sourceUrl", "title"]);
assert.ok(!JSON.stringify(first).includes("Private text"));
assert.deepEqual(mergeHistory(first, input, washoe, now), first);
const changed = { ...clip, title: "Updated hearing on surveillance technology" };
const revised = mergeHistory(first, edition(washoe, changed), washoe, now);
assert.deepEqual(revised.stories.map(s => s.title), [changed.title]);
const removed = { ...clip, title: "Corrected notice for a library meeting", excerpt: clip.title };
assert.deepEqual(mergeHistory(revised, edition(washoe, removed), washoe, now).stories, []);
const later = "2027-03-01T04:00:00Z";
const rolled = { ...edition(washoe), checkedAt: later };
assert.deepEqual(mergeHistory(first, rolled, washoe, Date.parse(later)), first);
assert.throws(() => mergeHistory(null, { ...rolled, stories: [clip] }, washoe, Date.parse(later)));

assert.notEqual(historyPath(washoe), historyPath(carson));
assert.throws(() => validHistory(first, carson, now));
assert.throws(() => mergeHistory(first, edition(carson), carson, now));
assert.throws(() => mergeHistory(null, edition(carson, clip), carson, now));
assert.throws(() => mergeHistory(null, { ...input, sources: [carson.sources[0].url] }, washoe, now));
assert.throws(() => validHistory({ ...first, reviewer: "private" }, washoe, now));
assert.throws(() => validHistory({ ...first, stories: [citation, citation] }, washoe, now));
for (const changes of [
  { excerpt: "" }, { draft: "private" }, { reviewerId: "private" },
  { publishedAt: "2026-12-21T04:00:01Z" }, { publishedAt: "invalid" },
  { sourceUrl: clip.sourceUrl + "?next=elsewhere" }, { sourceUrl: clip.sourceUrl + "#jump" },
  { sourceUrl: "http://thisisreno.com/2026/12/fixture-contract/" },
  { sourceUrl: "https://thisisreno.com.invalid/2026/12/fixture-contract/" },
  { sourceUrl: "https://thisisreno.com/2026/11/fixture-contract/" },
  { sourceUrl: "https://renonr.com/2026/12/21/fixture-contract/" },
  { sourceUrl: "https://washoelife.washoecounty.gov/not-registered/fixture-contract/" },
]) {
  assert.throws(() => validHistory({ ...first, stories: [{ ...citation, ...changes }] }, washoe, now));
}

// A new region can collect headlines without inheriting another area's issues.
const other: NewsRegion = {
  communityId: "fixture-county", name: "Fixture County", aliases: [],
  sources: [{ publisher: "Fixture", type: "reporting", url: "https://paper.example/feed/",
    origin: "https://paper.example", pathPattern: "^/story/[a-z-]+/$" }],
};
const local = { ...clip, sourceUrl: "https://paper.example/story/example/" };
assert.deepEqual(mergeHistory(null, edition(other, local), other, now), { communityId: other.communityId, stories: [] });
assert.throws(() => mergeHistory(null, edition(other, clip), other, now));

// Force the retention boundary. Every current citation must sort ahead of the older batch.
const old = Array.from({ length: 300 }, (_, i) => ({
  ...citation, publishedAt: "2026-08-01T16:00:00Z",
  sourceUrl: "https://thisisreno.com/2026/08/example-" + i + "/",
}));
const full = { ...first, stories: old };
assert.throws(() => validHistory({ ...full, stories: [...old, citation] }, washoe, now));
const capped = mergeHistory(full, input, washoe, now);
assert.equal(capped.stories.length, 300);
assert.deepEqual(capped.stories[0], citation);
assert.deepEqual(mergeHistory({ ...full, stories: old.reverse() }, input, washoe, now), capped);
console.log("Issue link history passed for approved publishers, corrections, reference matching, privacy, jurisdiction isolation and retention.");
