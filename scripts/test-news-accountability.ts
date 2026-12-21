import assert from "node:assert/strict";
import { carsonCenter } from "../lib/news/featured";
import { newsAccountability } from "../lib/news/news-accountability";
import type { NewsSubject } from "../lib/news/evidence";

const now = Date.parse("2026-12-21T03:00:00Z");
const feature = { ...carsonCenter, category: "Development" };
function story(key: string, title: string): NewsSubject {
  return { communityId: "carson-city", title, publishedAt: feature.publishedAt, category: "Government",
    sourceUrl: "https://www.carsonnow.org/12/20/2026/" + key };
}

async function test() {
  const office = story("office", "Mayor Lori Bagwell discusses Carson City housing plans");
  const invoice = story("invoice", "Carson City reviews software invoice CI100-00252376");
  const identified = story("contract", "Carson City contract No. 25300205");
  const named = story("work", "Lumos & Associates discusses Carmine Street rehabilitation");
  const excluded = [
    story("other-story", feature.title),
    story("other-project", "eBay plans water upgrades and South Carson Street landscaping"),
    story("other-name", "Mayor Lori Bagwellson considers a grant"),
    story("surname", "Bagwell weighs in on new budget"),
    story("no-party", "Carmine Street rehabilitation update"),
    story("no-scope", "Lumos & Associates signs city contract"),
    story("partial", "Carson City contract #25300205-A"),
    story("multiple", "Carson City contract #25300205 and contract #25300120"),
    story("mismatch", named.title + " under contract #99999999"),
    story("conflict", "Solenis July water treatment chemicals"),
    story("donor", "Casino Fandango plans development with city water system"),
    { ...invoice, communityId: "reno", sourceUrl: "other-city" },
    { ...office, publishedAt: "2027-01-01T00:00:00Z", sourceUrl: "future" },
  ];

  const result = await newsAccountability([feature, office, invoice, identified, named, ...excluded], now);
  for (const item of excluded) assert.ok(!result.has(item.sourceUrl), item.sourceUrl);
  const [announcement] = result.get(feature.sourceUrl)!;
  assert.equal(result.get(feature.sourceUrl)?.length, 1);
  assert.equal(announcement.kind, "official");
  assert.equal(announcement.date, "2026-12-18");
  assert.equal(announcement.href, "/officials/current-official-818378e0f1978802");
  assert.equal(announcement.sourceUrl, feature.primaryUrl);
  assert.equal(result.get(office.sourceUrl)?.[0].href, announcement.href);
  assert.equal(new URL(result.get(office.sourceUrl)![0].sourceUrl).hostname, "www.carsoncity.gov");

  const [vote, check] = result.get(invoice.sourceUrl)!;
  assert.equal(vote.kind, "authorization");
  assert.match(vote.title, /\$251,178\.00/);
  assert.match(vote.href, /case=tyler-technologies&kind=vote/);
  assert.equal(new URL(vote.sourceUrl).hostname, "carsoncity.granicus.com");
  assert.equal(check.kind, "payment");
  assert.match(check.title, /\$251,177\.93/);
  assert.match(check.href, /case=tyler-technologies&kind=payment/);
  assert.match(check.detail, /Check 911115961/);
  assert.equal(new URL(check.sourceUrl).hostname, "carsoncity.spending.socrata.com");
  const contract = result.get(identified.sourceUrl)!;
  assert.deepEqual(contract, result.get(named.sourceUrl));
  assert.match(contract[0].title, /Increase approved/);
  assert.match(contract[1].title, /One posted payment/);
  assert.match(contract[0].href, /case=lumos&kind=vote/);
  const county = (key: string, title: string, excerpt?: string): NewsSubject => ({
    communityId: "washoe-county", category: "Government", title, excerpt, publishedAt: feature.publishedAt,
    sourceUrl: "https://thisisreno.com/2026/12/" + key + "/",
  });
  const hill = county("hill", "Washoe County Commissioner Alexis Hill raises a budget question");
  const garcia = county("garcia", "Washoe County discusses policy", "Vice Chair Mariluz Garcia discussed the issue.");
  const motion = county("motion", "Board action 26-0351");
  const alternate = county("alternate", "Second sewer change", "The project is part of BCC action 26-0352.");
  const builder = county("builder", "Riverbend Trailhead update from Frank Lepori Construction");
  const po = county("po", "Riverbend construction details for purchase order 6500006463");
  const excludedCounty = [
    county("inexact", "Vice Chair Clara Andriola addresses advisory board"),
    county("no-office", "Alexis Hill addresses the community"),
    county("surname", "Commissioner Hill responds"),
    county("other", "District 2 Commissioner Alexis Hill"),
    county("wrong-role", "Mayor Alexis Hill"),
    county("former", "Former Commissioner Michael Clark"),
    county("incomplete", "Washoe County Commissioner Alexis Hillman"),
    county("erroneous", "Washoe County to consider contract #25300205"),
    county("generic", "Washoe County extends Axon contract"),
    county("later-axon", "New agreement for Axon Enterprise justice software and licenses"),
    county("invoice", "Axon invoice INUS418084 and county technology"),
    county("possible", "Kone elevator contract 41474350"),
    county("ambiguous", "Sierra Nevada Construction, Inc. and Street resurfacing and Pleasant Valley sewer work"),
    county("wrong-ref", "Riverbend Trailhead update from Frank Lepori Construction", "Contract 12345678"),
    county("multiple", "Board action 26-0352 and BCC action 26-0349"),
    county("wrong-action", "Contract 26-0351"), county("part", "Board action 26-0351-A"),
    { ...motion, communityId: "reno", sourceUrl: "city" },
    { ...hill, communityId: "carson-city", sourceUrl: "outside" },
  ];
  const bulletin = { ...county("summary", "Top headlines from the Board of County Commissioners meeting"),
    publishedAt: "2026-12-15T23:16:14Z",
    sourceUrl: "https://washoelife.washoecounty.gov/washoe-county/top-headlines-from-the-board-of-county-commissioners-meeting-20-41/" };
  const cameras = { ...county("washoe-axon-surveillance-contract-extended", "Washoe County extends Axon contract despite calls to wait"),
    publishedAt: "2026-12-18T01:00:00Z" };
  const bonus = { ...county("washoe-county-manager-bonus-extension", "Washoe County manager awarded bonus, three-year contract extension"),
    publishedAt: "2026-12-18T21:00:00Z" };
  const countyRows = await newsAccountability([feature,hill,garcia,motion,alternate,builder,po,bulletin,cameras,bonus,...excludedCounty],now);
  for (const item of excludedCounty) assert.ok(!countyRows.has(item.sourceUrl),item.sourceUrl);
  assert.equal(countyRows.get(hill.sourceUrl)?.[0].href, "/officials/current-official-41f8d7bea1b0e44a");
  assert.match(countyRows.get(garcia.sourceUrl)![0].detail, /publisher excerpt/);
  assert.equal(countyRows.get(garcia.sourceUrl)?.[0].sourceUrl,"https://www.washoecounty.gov/bcc/profile/index.php");
  assert.deepEqual(countyRows.get(feature.sourceUrl),[announcement]);
  const [amendment] = countyRows.get(motion.sourceUrl)!;
  assert.match(amendment.href,/communityId=washoe-county&case=snc&kind=vote/);
  assert.match(amendment.detail,/26-0351/);
  assert.doesNotMatch(amendment.detail,/26-0349|26-0352/);
  assert.match(amendment.title,/\$31,750\.00/);
  assert.match(countyRows.get(alternate.sourceUrl)![0].title,/\$5,111,861\.86/);
  assert.equal(amendment.date,"2026-05-26");
  assert.equal(new URL(amendment.sourceUrl).hostname,"washoe-nv.legistar.com");
  assert.equal(countyRows.get(builder.sourceUrl)?.[0].kind,"authorization");
  assert.deepEqual(countyRows.get(po.sourceUrl),countyRows.get(builder.sourceUrl));
  assert.ok(![...countyRows.values()].flat().some(e=>e.kind==="payment"));
  const axon = countyRows.get(cameras.sourceUrl)!;
  assert.deepEqual(axon.map(e=>e.kind),["decision","official"]);
  assert.equal(axon[1].href,countyRows.get(hill.sourceUrl)?.[0].href);
  assert.match(axon[1].detail,/comments do not establish/);
  const manager = countyRows.get(bonus.sourceUrl)!;
  assert.deepEqual(manager.map(e=>e.kind),["decision"]);
  assert.match(manager[0].detail,/Kate Thomas/);
  assert.deepEqual(countyRows.get(bulletin.sourceUrl),[...axon,...manager]);
  for(const link of [...axon,...manager]) {
    assert.equal(link.sourceUrl,bulletin.sourceUrl);
    assert.equal(link.date,"2026-12-15");
    if(link.kind==="decision")assert.equal(link.href,"/events/meeting-washoe-county-commission-legistar-1347930");
    assert.doesNotMatch(link.detail,/\$|24-0783|paid/i);
  }
  assert.equal((await newsAccountability([{...cameras,publishedAt:bonus.publishedAt}],now)).size,0);
  assert.equal((await newsAccountability([{...bonus,title:"New topic"}],now)).size,0);
  await assert.rejects(()=>newsAccountability([{...bulletin,communityId:"reno"}],now),/news_accountability_unavailable/);
  console.log("Carson and Washoe news links passed for verified announcements, official roles, scoped approvals and payment gaps.");
}

void test();
