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
  console.log("News links passed for announcement attribution, official roles, documented approvals and posted payments.");
}

void test();
