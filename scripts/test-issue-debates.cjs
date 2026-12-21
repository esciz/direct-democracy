// node --import tsx scripts/test-issue-debates.cjs
// Exercise the actual pages, server action, board and video form in memory.
// Never touch a session, database, camera, upload or notification service.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { renderToStaticMarkup } = require("react-dom/server");
const { topics, topicById, topicHref } = require("../lib/issue-tracker/topics.ts");
const { actionPaths } = require("../lib/issue-tracker/organize.ts");
const { issueForumPath, issueMotion, issueSubject } = require("../lib/participation/issue.ts");
const { emptyBoard, forumDestination, updateBoard } = require("../lib/participation/forum.ts");
const { publicDiscussions } = require("../lib/civic/project.ts");
const { carsonCenter } = require("../lib/news/featured.ts");

const issue = topicById("washoe-surveillance");
const other = topicById("washoe-road-and-sewer");
const carson = topicById("carson-data-centers");
const source = topicHref(issue);
const paths = actionPaths(issue);
const params = t => ({ communityId: t.communityId, issue: t.id });
const board = emptyBoard();
const owner = { id: "local-member", publicName: "Unit Tester", moderator: false };
const outsider = { ...owner, id: "another-member" };
const form = data => {
  const fields = new FormData();
  for (const [name, value] of Object.entries(data)) fields.set(name, value);
  return fields;
};
const write = (data, user = owner) => updateBoard(board, user, form(data), undefined, issue.communityId, []);
const storage = {
  async readCollection(key) { return key === "forum-" + issue.communityId ? board : emptyBoard(); },
  async changeCollection(key, init, mutate) {
    assert.equal(key, "forum-" + issue.communityId);
    return mutate(board);
  },
};
let member = null;
let published = [carsonCenter];
const members = { participationMember: async () => member, publicNames: async () => new Map([[owner.id, owner.publicName]]) };
const refreshed = new Set();
class Redirect extends Error {}
const mocks = {
  "server-only": {},
  "next/navigation": { redirect: url => { throw new Redirect(url); } },
  "next/cache": { revalidatePath: path => refreshed.add(path) },
  "@/lib/participation/storage": storage,
  "@/lib/participation/member": members,
  "@/lib/organizations/store": {},
  "@/lib/news/public": { publishedQuestions: async () => published },
  "@/lib/community/communities": { getCommunityById: id => ({ id, name: id }), getGeographicCommunities: () => [] },
  "@/lib/server/auth-session": {},
  "@/lib/auth/guards": {},
  "@/lib/debates/store": {},
  "@/lib/debates/recommendations": {},
  "@/components/domain/recommended-debate-panel": {},
  "@/lib/debates/video/actions": { updateVideoRound: () => assert.fail("no uploads") },
  "@/lib/debates/video/store": { readVideoFeed: async () => ({
    viewer: member, available: true, rounds: [{ id: "sample", sample: true, question: "Example", number: 1 }],
  }) },
};
const originalLoad = Module._load;
Module._load = function (name, parent, ...args) {
  if (parent?.filename.endsWith("/participation/actions.ts")) {
    if (name === "./storage") return storage;
    if (name === "./member") return members;
  }
  return Object.hasOwn(mocks, name) ? mocks[name] : originalLoad.call(this, name, parent, ...args);
};

async function main() {
  const text = require("../app/discussions/page.tsx").default;
  const video = require("../app/debates/page.tsx").default;
  const { participate } = require("../lib/participation/actions.ts");
  const render = async (page, extra = {}) => renderToStaticMarkup(await page({ searchParams: Promise.resolve({ ...params(issue), ...extra }) }));
  for (const t of topics) {
    assert.equal(issueSubject(topicHref(t), t.communityId), t);
    assert.ok(t.question.length <= 160 && issueMotion(t).question.length <= 140);
    for (const page of ["groups", "discussions", "debates"]) {
      const path = actionPaths(t)[page];
      assert.equal(forumDestination(path), path);
      assert.equal(forumDestination(path + "&issue=" + t.id), null);
    }
  }
  assert.equal(forumDestination(paths.discussions + "&group=unknown"), null);
  assert.equal(forumDestination(paths.debates.replace(issue.communityId, carson.communityId)), null);
  assert.equal(forumDestination(paths.groups + "#organize"), paths.groups + "#organize");
  const create = { action: "create-topic", source, issue: issue.id, question: "How can residents verify the cost?" };
  for (const invalid of [{ source: "" }, { source: topicHref(other) }, { source: source + "#injected" },
    { source: topicHref(carson), issue: carson.id }, { issue: "bogus" }]) {
    assert.throws(() => write({ ...create, ...invalid }), /invalid/);
  }
  assert.throws(() => write(create, null), /signin/);
  assert.equal(board.topics.length, 0);
  member = owner;
  const submit = data => participate(form({ ...params(issue), ...data })).catch(error => {
    if (!(error instanceof Redirect)) throw error;
    return error.message;
  });
  const groupUrl = await submit({ page: "groups", action: "create-group", name: "Test group", purpose: "Review spending together." });
  const group = board.groups[0].id;
  assert.ok(groupUrl.includes("group=" + group) && groupUrl.includes("issue=" + issue.id));
  const privatePath = issueForumPath("discussions", issue, group);
  const campaignPath = issueForumPath("groups", issue, group) + "#campaigns";
  assert.equal(forumDestination(campaignPath), campaignPath);
  const publicUrl = await submit(create);
  const publicThread = board.topics[0];
  assert.equal(publicThread.source, source);
  assert.ok(publicUrl.includes("topic=" + publicThread.id) && publicUrl.includes("issue=" + issue.id));
  assert.ok(refreshed.has("/issues/tracker/" + issue.id));
  const privateForm = { ...create, group, audience: group, question: "Which private notes should we examine?" };
  assert.throws(() => write({ ...privateForm, audience: "" }), /restricted/);
  assert.throws(() => write(privateForm, outsider), /restricted/);
  const privateUrl = await submit(privateForm);
  const privateThread = board.topics[0];
  const privateLink = privatePath + "&topic=" + privateThread.id;
  assert.equal(forumDestination(privateUrl), privateLink);
  const comment = { action: "comment", topic: privateThread.id, group, issue: issue.id, text: "Private test comment" };
  assert.throws(() => write(comment, outsider), /restricted/);
  assert.throws(() => write({ ...comment, issue: other.id }), /restricted/);
  assert.throws(() => write({ ...comment, topic: "square" }), /restricted/);
  assert.equal(forumDestination(await submit(comment)), privateLink);
  write({ action: "create-topic", question: "Axon keyword alone should not link this" });
  const unrelated = board.topics[0];
  assert.ok(!publicDiscussions(board, { id: issue.communityId }, new Map([[owner.id, owner.publicName]]))
    .some(item => /private/i.test(item.title + item.text)));

  member = null;
  const before = JSON.stringify(board);
  const guest = await render(text);
  assert.ok(guest.includes(issue.title) && guest.includes(source) && guest.includes(publicThread.question));
  assert.ok(guest.includes(encodeURIComponent(paths.discussions)));
  assert.doesNotMatch(guest, /private notes|Town square|Axon keyword|Test group|Start a text debate/);
  assert.ok((await render(text, { topic: publicThread.id })).includes(encodeURIComponent(paths.discussions + "&topic=" + publicThread.id)));
  assert.ok((await render(text, { group, topic: privateThread.id })).includes(encodeURIComponent(privateLink)));
  assert.ok(!(await render(text, { topic: unrelated.id })).includes(unrelated.question));
  assert.ok((await render(text, params(carson))).includes(carsonCenter.question));
  published = [];
  assert.ok(!(await render(text, params(carson))).includes(carsonCenter.question));
  for (const page of [text, video]) {
    assert.match(await render(page, { communityId: carson.communityId }), /isn’t available in this community/);
    assert.match(await render(page, { issue: ["bogus", issue.id] }), /isn’t available in this community/);
  }
  const guestVideo = await render(video);
  assert.ok(guestVideo.includes(encodeURIComponent(paths.debates)) && !guestVideo.includes('name="counterpoint"'));
  member = outsider;
  assert.doesNotMatch(await render(text, { group }), /private notes|Start a text debate|Test group/);
  assert.doesNotMatch(await render(text, { topic: privateThread.id }), /private notes|Private test comment/);
  assert.doesNotMatch(await render(video), /name="counterpoint"/);
  member = { ...owner, trusted: true };
  const list = await render(text, { q: "forged prefill" });
  assert.ok(list.includes(publicThread.question) && list.includes(privateThread.question));
  assert.ok(list.includes('value="' + issue.question + '"') && !list.includes("forged prefill"));
  const scoped = await render(text, { group });
  assert.ok(scoped.includes(privateThread.question) && !scoped.includes(publicThread.question));
  assert.ok(scoped.includes('name="audience" value="' + group + '"') && !scoped.includes('name="partner"'));
  assert.ok((await render(text, { group, topic: privateThread.id })).includes(comment.text));
  const trusted = await render(video);
  assert.ok(trusted.includes('value="' + issueMotion(issue).question + '"') && trusted.includes('name="counterpoint"'));
  assert.doesNotMatch(await render(video, { round: "unrelated" }), /name="counterpoint"/);
  published = [carsonCenter];
  assert.ok((await render(video, params(carson))).includes('value="' + carsonCenter.question + '"'));
  assert.equal(JSON.stringify(board), before, "rendering must never mutate the board");
  board.groups[0].campaigns = [{ supporters: [], signatures: [], rsvps: [], speakers: [{ user: owner.id, date: "test" }] }];
  write({ action: "leave", group, issue: issue.id });
  assert.deepEqual(board.groups[0].campaigns[0].speakers, []);
  assert.doesNotMatch(await render(text, { group, topic: privateThread.id }), /private notes|Private test comment/);
  console.log("Issue debate links, audience privacy, local sources, replies, guest access and trusted video forms passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { Module._load = originalLoad; });
