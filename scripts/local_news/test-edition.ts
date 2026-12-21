import assert from "node:assert/strict";
import { carsonCenter } from "../../lib/news/featured";
import { validatedEdition, mergeEdition, feedStories, editionItems, reviewedStory, feeds, isCarson, isFeature } from "../../lib/news/coverage";

const now = Date.parse("2026-12-21T03:00:00Z");
const later = {...reviewedStory,title:"Local employment rates released",category:"Labor" as const,
  sourceUrl:"https://www.carsonnow.org/12/20/2026/employment-report",publishedAt:"2026-12-21T01:00:00Z"};
const original={checkedAt:"2026-12-21T02:59:00Z",sources:[...feeds],stories:[{...reviewedStory,title:"Publisher title for the eBay announcement"},later]};
const edition=mergeEdition(null,original,now);
assert.deepEqual(editionItems(edition,now),[later,reviewedStory]);
assert.equal(editionItems(edition,now).filter(isFeature).length,1);
assert.deepEqual(feedStories(editionItems(edition,now),now),[reviewedStory,later]);
assert.deepEqual(editionItems(null,now),[reviewedStory]);
assert.deepEqual(editionItems(null,Date.parse(carsonCenter.publishedAt)-1),[]);
assert.deepEqual(feedStories(editionItems(edition,now),now+8*86400000),[]);
assert.equal(isCarson("carson-city"),true);
assert.equal(isCarson("Carson City County"),true);
assert.equal(isCarson("Reno"),false);
assert.ok(carsonCenter.question.length<=140 && carsonCenter.sideA.length<=48 && carsonCenter.sideB.length<=48);
assert.equal(new URL("https://example.org"+carsonCenter.discussionHref).searchParams.get("topic"),carsonCenter.topicId);
assert.equal(new URL("https://example.org"+carsonCenter.debateHref).searchParams.get("from"),carsonCenter.slug);
const replacement={...later,title:"Revised employment report for November"};
const partial=mergeEdition(edition,{checkedAt:"2026-12-21T03:00:00Z",sources:[feeds[1]],stories:[replacement]},now);
assert.deepEqual(partial.stories,[replacement,original.stories[0]]);
assert.throws(()=>mergeEdition(partial,original,now),/stale/);
assert.throws(()=>mergeEdition(null,original,now+3600000),/stale/);
assert.throws(()=>validatedEdition({...original,sources:[]},now));
assert.throws(()=>validatedEdition({...original,sources:["https://www.carsonnow.org/other"]},now));
assert.throws(()=>validatedEdition({...original,stories:[later,later]},now));
for (const changes of [
  {title:"<script>alert()</script>"},{category:"Opinion"},{description:"full article"},
  {sourceUrl:"http://www.carsonnow.org/12/20/2026/employment-report"},
  {sourceUrl:"https://www.carsonnow.org.evil.invalid/12/20/2026/employment-report"},
  {sourceUrl:later.sourceUrl+"?redirect=example"},{sourceUrl:later.sourceUrl.replace("12/20","12/21")},
  {publishedAt:"2026-12-21T08:00:00Z"},{publishedAt:"unknown"},
]) assert.throws(()=>validatedEdition({...original,stories:[{...later,...changes}]},now));
const expired=mergeEdition(edition,{checkedAt:"2027-01-21T03:00:00Z",sources:[feeds[0]],stories:[]},Date.parse("2027-01-21T03:00:00Z"));
assert.deepEqual(expired.stories,[]);
assert.deepEqual(editionItems(expired,Date.parse(expired.checkedAt)),[reviewedStory]);
console.log("Headline validation, deduplication, publication windows and topic links passed.");
