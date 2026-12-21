// Exercise the real campaign and inbox actions using isolated, in-memory
// memberships and calendar projections. No external access or accounts.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { renderToReadableStream } = require("react-dom/server");
const { overlay } = require("../lib/meeting-watch/projection.ts");
const { watchRegion } = require("../lib/meeting-watch/registry.ts");
const { emptyBoard } = require("../lib/participation/forum.ts");

let now = Date.parse("2030-04-01T17:00Z");
const communityId = "washoe-county";
const issue = "washoe-surveillance";
const group = "22462443-4df2-48ee-b22c-32676285a842";
const owner = { id: "owner", moderator: false };
const member = { id: "speaker", moderator: false };
const meeting = {
  meetingId: "meeting-washoe-1", jurisdiction: "Washoe County, NV", body: "Board of County Commissioners",
  date: "2030-04-03", title: "Commission meeting", status: "listed", items: [], agendaUrl: null,
  url: "https://www.directyourdemocracy.com/events/meeting-washoe-1",
};
const agenda = {
  ...meeting, agendaUrl: "https://washoe-nv.legistar.com/agenda.pdf",
  items: [{ item: "6", title: "For possible action on the Axon contract", page: 2 }],
};
const released = { calendar: [], votes: [], aliases: new Map() };
let calendar = [meeting], viewer = owner, board = emptyBoard(), unavailable = false;
board.groups.push({ id: group, name: "Test group", members: [owner.id, member.id], author: owner.id,
  requests: [], flags: [], approval: false, date: new Date(now).toISOString(), purpose: "Test planning." });
const store = {
  forumKeys: async () => [communityId],
  async readCollection(key) {
    assert.equal(key, "forum-" + communityId);
    return structuredClone(board);
  },
  async changeCollection(key, init, mutate) {
    const copy = await store.readCollection(key);
    const result = await mutate(copy);
    board = copy;
    return result;
  },
};
class Redirect extends Error {}
const mocks = {
  "server-only": {},
  "next/cache": { revalidatePath() {} },
  "next/navigation": { redirect(path) { throw new Redirect(path); } },
  "@/lib/organizations/store": {},
  "@/lib/participation/actions": { participate: () => assert.fail("unexpected form") },
  "@/lib/participation/member": { participationMember: async () => viewer },
  "@/lib/participation/storage": store,
  "./sources-db": { localNews: async () => [], localPetitions: async () => [], localQuestions: async () => [] },
  "@/lib/ai/meetings": { meetingIndex: () => released },
  "../meeting-watch/projection": {
    async watchedIndex(id, at) {
      await Promise.resolve();
      if (unavailable) throw Error("fixture_unavailable");
      assert.equal(at, now);
      if (id !== communityId) return released;
      const current = calendar.map(row => ({ ...row, id: row.meetingId, day: row.date }));
      return overlay(released, { region: watchRegion(id), current }, at);
    },
  },
};
const load = Module._load;
Module._load = function (name, ...args) {
  return Object.hasOwn(mocks, name) ? mocks[name] : load.call(this, name, ...args);
};
const { campaignRecords, liveCampaignRecords } = require("../lib/organizing/campaign-records.ts");
const { campaignViews } = require("../lib/organizing/campaigns.ts");
const { changeCampaign } = require("../lib/organizing/campaign-actions.ts");
const { groupInbox } = require("../lib/organizing/inbox.ts");
const { organize, readGroupInbox } = require("../lib/organizing/actions.ts");
const groupsPage = require("../app/groups/page.tsx").default;
const { eventSourceId } = require("../lib/organizing/sources.ts");

async function change(action, fields, expected) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ communityId, group, ...fields })) form.set(key, value);
  await assert.rejects(() => action(form), e => e instanceof Redirect && e.message.includes(expected));
}
const view = async () => campaignViews(board, viewer, group, await liveCampaignRecords(communityId), now)[0];
const notices = async () => (await groupInbox()).alerts.filter(a => a.item.issueId === issue).map(a => a.item);

async function render(campaign) {
  const page = await groupsPage({ searchParams: Promise.resolve({ communityId, issue, group, campaign }) });
  const stream = await renderToReadableStream(page);
  await stream.allReady;
  return new Response(stream).text();
}

async function run() {
  assert.equal(campaignRecords(communityId).events.length, 0);
  assert.equal((await liveCampaignRecords("carson-city")).events.length, 0);
  const event = (await liveCampaignRecords(communityId)).events[0];
  assert.equal(event.id, eventSourceId(meeting.meetingId));
  await change(changeCampaign, { action: "create", title: "Review the contract",
    goal: "Compare technology costs.", target: "12", meeting: event.id, meetingDate: event.date, issue }, "result=created");
  viewer = member;
  assert.deepEqual(await notices(), []); // Calendar-only notice cannot imply an action.
  const { id: campaign, revision } = await view();
  const commitment = { action: "speak", campaign, revision, enabled: "1", meetingDate: meeting.date };
  await change(changeCampaign, commitment, "result=saved");
  assert.equal((await view()).speaking, true);
  calendar = [agenda];
  assert.match(await render(), /For possible action on the Axon contract/);
  assert.match(await render(campaign), /Prepare my comment/);
  const [first] = await notices();
  assert.equal(first.read, false);
  await change(organize, { action: "read", target: first.id }, "alert=read");
  assert.equal((await notices())[0].read, true);
  commitment.revision = (await view()).revision;
  const moved = { ...agenda, date: "2030-04-04", status: "rescheduled" };
  calendar = [moved];
  const revised = await view();
  assert.ok(revised.reconfirmSpeaking && !revised.speaking && revised.volunteers === 0);
  await change(changeCampaign, commitment, "result=stale");
  await change(organize, { action: "read", target: first.id }, "alert=stale");
  const [latest] = await notices();
  assert.notEqual(latest.id, first.id);
  assert.equal(latest.read, false);
  await change(readGroupInbox, { item: latest.id }, "groupStatus=read");
  assert.equal((await notices())[0].read, true);
  // The official clock is decisive at the minute a meeting starts. The
  // campaign keeps its link and members can still withdraw prior choices.
  now = Date.parse("2030-04-04T16:59:00Z");
  calendar = [{ ...moved, time: "10:00" }];
  const onTime = await view();
  assert.ok(onTime.canRsvp);
  assert.match(onTime.evidence.event.href, /events\/watch\?communityId=washoe-county/);
  const before = await render(campaign);
  assert.match(before, /Volunteer for new date/);
  assert.match(before, /I plan to attend/);
  const current = { ...commitment, revision: onTime.revision, meetingDate: moved.date };
  viewer = owner;
  const slot = event.id + "@" + moved.date;
  assert.ok((await render(campaign)).includes(slot));
  assert.ok((await render("new")).includes(event.id));
  now += 60_000;
  assert.ok(!(await render(campaign)).includes(slot));
  assert.ok(!(await render("new")).includes(event.id));
  await change(changeCampaign, { action: "meeting", campaign, slot, revision: (await view()).revision }, "result=unavailable");
  viewer = member;
  const after = await view();
  assert.equal(after.canRsvp, false);
  assert.equal(after.evidence.event.id, event.id);
  assert.deepEqual((await liveCampaignRecords(communityId)).events, []);
  assert.deepEqual(await notices(), []);
  const html = await render(campaign);
  assert.doesNotMatch(html, /I plan to attend|Prepare my comment|Volunteer for new date/);
  assert.match(html, /Withdraw offer to speak/);
  for (const action of ["rsvp", "speak"]) {
    await change(changeCampaign, { ...current, action }, "result=unavailable");
  }
  calendar = [{ ...moved, status: "cancelled" }];
  assert.deepEqual(await notices(), []);
  assert.equal((await view()).canRsvp, false);
  assert.doesNotMatch(await render(campaign), /Prepare my comment/);
  await change(changeCampaign, { ...commitment, meetingDate: moved.date }, "result=unavailable");
  unavailable = true;
  assert.equal((await groupInbox()).partial, true);
  await change(changeCampaign, { ...commitment, enabled: "0" }, "result=saved");
  assert.equal(board.groups[0].campaigns[0].speakers.length, 0);
  unavailable = false;
  calendar = [agenda];
  board.groups[0].members = [owner.id];
  assert.deepEqual((await groupInbox()).memberships, []);
  assert.doesNotMatch(await render(campaign), /Review the contract|Prepare my comment|Axon contract/);
  await change(changeCampaign, commitment, "result=restricted");
  console.log("Watched meetings passed for private group planning, agenda arrival, both receipt paths, meeting start, changes and withdrawal.");
}
const clock = Date.now;
Date.now = () => now;
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  Date.now = clock;
  Module._load = load;
});
