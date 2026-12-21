// Reviewed civic questions are site content. No member, rating or vote is implied.
const slug = "ebay-carson-city-data-center";
const communityId = "carson-city";
const topicId = "87bd168d-da8f-44f5-be20-d69494d002fc";

export const carsonCenter = {
  slug, communityId, topicId,
  jurisdictionName: "Carson City",
  title: "eBay plans a data center along US 50 East in Carson City",
  question: "Should Carson City require public reports on water use, electricity demand and shared utility costs for eBay’s proposed data center?",
  sideA: "Require project-specific public reports",
  sideB: "Use existing utility and permit oversight",
  context: "eBay says the proposed facility would use a closed cooling loop and help fund a city water tank. What should residents be able to verify, who should pay for upgrades, and how often should the city report back?",
  publishedAt: "2026-12-20T20:30:17Z",
  storyHref: "/news/" + slug,
  discussionHref: "/discussions?communityId=" + communityId + "&topic=" + topicId,
  debateHref: "/debates?communityId=" + communityId + "&from=" + slug,
  sourceUrl: "https://www.carsonnow.org/12/20/2026/ebay-announces-carson-city-waterless-cooling-data-center-plans-along-us-50-east-corridor",
  primaryUrl: "https://www.ebayinc.com/stories/news/ebay-and-mayor-bagwell-announce-waterless-design-data-center-in-carson-city/",
} as const;

export type NewsQuestion = Omit<{ [K in keyof typeof carsonCenter]: string }, "primaryUrl"> & {
  primaryUrl?: string;
};
