// Run with node --import tsx scripts/test-news-boards.cjs.
// Render the real routes with in-memory editorial decisions and viewer roles.
// Never use a live account, board, auth cookie, database, or storage client.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { carsonCenter } = require("../lib/news/featured.ts");
const { ledgerKey, publishedRows } = require("../lib/news/review.ts");

const city = carsonCenter.communityId;
const item = { title: "Transit service expansion", category: "Infrastructure", publishedAt: "2020-04-17T20:00:00Z",
  sourceUrl: "https://www.carsonnow.org/04/17/2020/synthetic-transit-test" };
const prompt = { topicId: "3522fe37-02f4-40f4-9b6b-c9dca5cc10f0", question: "Should transit hours expand?",
  context: "What would a longer schedule mean for residents?", sideA: "Extend hours", sideB: "Keep the schedule" };
const history = [{ status: "published", reviewer: "private-reviewer-id", at: "2020-04-18T20:00:00Z" }];
const ledger = { reviews: [{ item, prompt, history }] };
const [story] = publishedRows(ledger);
const board = { groups: [], topics: [], replies: [] };
let viewer = null;

const storage = { readCollection: async key => {
  if (key === ledgerKey) return ledger;
  assert.ok(["forum-carson-city", "forum-reno"].includes(key));
  return board;
} };
const mocks = {
  "server-only": {},
  "../participation/storage": storage,
  "@/lib/participation/storage": storage,
  "@/lib/participation/member": { participationMember: async () => null, publicNames: async () => new Map() },
  "@/lib/participation/actions": { participate: () => assert.fail("Read-only check") },
  "@/lib/community/communities": { getCommunityById: id => ({ id, name: id }), getGeographicCommunities: () => [] },
  "@/lib/server/auth-session": { getCurrentUser: async () => ({ id: "test", primaryCommunityId: city }) },
  "@/lib/auth/guards": { canUserCreateDebate: () => false },
  "@/lib/debates/store": { getPhaseOneDebates: async () => [] },
  "@/lib/debates/recommendations": { getRecommendedDebatesForUser: async () => [] },
  "@/lib/debates/video/store": { readVideoFeed: async () => ({ viewer }) },
  "@/components/domain/recommended-debate-panel": { RecommendedDebatePanel: () => null },
  "@/components/domain/video-debates": { VideoDebates: ({ initialTopic }) =>
    initialTopic ? createElement("span", { "data-composer": initialTopic.question }, initialTopic.a, initialTopic.b) : null },
};
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  return Object.hasOwn(mocks, name) ? mocks[name] : originalLoad.call(this, name, ...args);
};

async function main() {
  const text = require("../app/discussions/page.tsx").default;
  const video = require("../app/debates/page.tsx").default;
  const render = async (page, params) => {
    const html = renderToStaticMarkup(await page({ searchParams: Promise.resolve({ communityId: city, ...params }) }));
    assert.ok(!html.includes(history[0].reviewer));
    return html;
  };
  for (const page of [text, video]) {
    const html = await render(page);
    assert.ok(html.includes(story.question));
    assert.ok(html.includes(carsonCenter.question));
    assert.ok(html.includes("More questions in the news"));
    assert.ok(!(await render(page, { communityId: "reno" })).includes(story.question));
  }
  const reply = await render(text, { topic: story.topicId });
  assert.ok(reply.includes(encodeURIComponent(story.discussionHref)));
  assert.ok(reply.includes(story.slug));
  const link = { from: story.slug };
  const guest = await render(video, link);
  assert.ok(guest.includes(encodeURIComponent(story.debateHref)));
  assert.ok(!guest.includes("data-composer"));
  viewer = { trusted: false };
  assert.ok(!(await render(video, link)).includes("data-composer"));
  viewer = { trusted: true };
  assert.ok((await render(video, link)).includes('data-composer="' + story.question + '"'));
  assert.ok(!(await render(video, { ...link, round: "test-round" })).includes("data-composer"));
  assert.ok(!(await render(video, { ...link, communityId: "reno" })).includes("data-composer"));
  assert.ok((await render(text, { topic: carsonCenter.topicId })).includes(carsonCenter.question));
  history.push({ status: "withdrawn", reviewer: "test", at: "2020-04-19T20:00:00Z" });
  const unavailable = await render(video, link);
  assert.ok(!unavailable.includes(story.question) && unavailable.includes("This question is unavailable"));
  assert.ok(!unavailable.includes("data-composer"));
  assert.ok(!(await render(text, { topic: story.topicId })).includes(story.question));
  console.log("News prompts, community scope, sign-in, trusted video prefill and withdrawal passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { Module._load = originalLoad; });
