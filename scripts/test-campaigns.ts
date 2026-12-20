import assert from "node:assert/strict";
import { applyCampaign, campaignViews, flaggedCampaigns } from "../lib/organizing/campaigns";
import type { CampaignRecords } from "../lib/organizing/campaign-records";
import type { CivicSource } from "../lib/organizing/sources";
import { groupUpdates } from "../lib/organizing/updates";
import { emptyBoard, ForumError, forumDestination, updateBoard, type Actor } from "../lib/participation/forum";

// Pure synthetic actors and an in-memory record index, with no requests or account writes.
const owner = { id: "private-founder", moderator: false };
const member = { id: "private-member", moderator: false };
const other = { id: "private-other", moderator: false };
const mod = { id: "private-moderator", moderator: true };
const now = Date.parse("2031-01-16T07:59:00Z"); // January 15 in Nevada
const launch = {
  title: "Safer crossings", goal: "Have the board adopt a safer crossing plan.", target: "20",
  petition: "We ask the board to install protected crossings.", deadline: "2031-02-12",
};
const meeting: CivicSource = {
  kind: "event", id: "event-1", date: "2031-01-22", title: "County board", detail: "Meeting",
  href: "/events/meeting-1",
};
const decision: CivicSource = {
  kind: "decision", id: "decision-1", date: "2031-01-15", title: "Pedestrian safety", detail: "Named votes",
  href: "/decisions/rollcall-1",
};
function catalog(events: CivicSource[] = [meeting], decisions: CivicSource[] = [decision]): CampaignRecords {
  return {
    events, decisions,
    resolve: input => {
      const event = events.find(row => row.id === input.event) ?? null;
      return {
        event, changed: !!event && event.date !== input.eventDate, upcoming: !!event,
        decision: decisions.find(row => row.id === input.decision) ?? null,
        matches: [], choices: decisions,
      };
    },
  };
}

type Fields = Record<string, string>;
function form(action: string, fields: Fields) {
  const form = new FormData();
  form.set("action", action);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

function sample() {
  const board = emptyBoard();
  updateBoard(board, owner, form("create-group", { name: "Road safety", purpose: "Make crossings accessible." }));
  const group = board.groups[0];
  const manage = (viewer: Actor, action: string) => updateBoard(board, viewer, form(action, { group: group.id }));
  manage(member, "join");
  const view = (viewer: Actor | null, records = catalog(), time = now) =>
    campaignViews(board, viewer, group.id, records, time);
  const change = (viewer: Actor | null, action: string, fields: Fields = {}, records = catalog(), time = now) => {
    const c = action === "remove" ? flaggedCampaigns(board, viewer)[0] : view(viewer, records, time)[0];
    return applyCampaign(board, viewer, form(action, {
      group: group.id, campaign: group.campaigns?.[0]?.id ?? "", revision: c?.revision ?? "", ...fields,
    }), records, time);
  };
  const deny = (code: string, ...args: Parameters<typeof change>) => {
    const before = structuredClone(board);
    assert.throws(() => change(...args), e => e instanceof ForumError && e.message === code, args[1]);
    assert.deepEqual(board, before, "Rejected actions leave the board intact");
  };
  return { board, group, manage, view, change, deny };
}

const yes = { enabled: "1" };
const no = { enabled: "0" };
const rsvp = { ...yes, meetingDate: meeting.date };
const plan = { meeting: meeting.id, meetingDate: meeting.date };
const outcome = { decision: decision.id, assessment: "partial", note: "The board approved only the first crossing." };

{
  const { group, board, change, view, deny } = sample();
  const id = change(owner, "create", launch).campaign;
  const route = "/groups?communityId=reno";
  const groupPath = route + "&group=" + group.id;
  const target = groupPath + "&campaign=" + id;
  assert.equal(forumDestination(target + "&next=https://example.invalid"), target);
  assert.equal(forumDestination(route + "&campaign=" + id), route);
  assert.equal(forumDestination(groupPath + "&campaign=../private"), groupPath);
  assert.equal(forumDestination(groupPath + "&campaign=new"), groupPath);
  for (const actor of [null, other, mod]) {
    assert.deepEqual(view(actor), []);
    deny(actor ? "restricted" : "signin", actor, "support", yes);
  }
  deny("restricted", member, "create", launch);
  for (const action of ["close", "meeting", "outcome", "clear-outcome"]) deny("restricted", member, action);
  deny("unavailable", owner, "support", { ...yes, group: "other" });
  deny("unavailable", owner, "support", { ...yes, campaign: "other" });
  deny("stale", member, "sign", { ...yes, revision: "old" });
  deny("stale", member, "sign", { ...yes, revision: view(owner)[0].revision });
  deny("stale", owner, "close", { revision: view(member)[0].revision });
  deny("unavailable", member, "rsvp", rsvp);
  deny("invalid", member, "support", { enabled: "true" });
  deny("duplicate", owner, "create", { ...launch, title: " SAFER    crossings " });
  deny("invalid", owner, "edit", { goal: "Change after collection" });
  const before = groupUpdates(board, member, group.id, "reno", [], now);
  assert.equal(before?.updates.find(item => item.kind === "campaign")?.href, target);
  const raw = structuredClone(group.campaigns![0]);
  change(member, "sign", { ...yes, user: other.id, petition: "Alter the petition" });
  assert.equal(view(member)[0].supporting, false);
  assert.equal(view(member)[0].petition, launch.petition);
  change(member, "sign", yes);
  change(member, "support", yes);
  change(member, "support", yes);
  const c = view(owner)[0];
  assert.equal(c.supporters, 1);
  assert.equal(c.signatures, 1);
  assert(!c.signed && !c.supporting && c.owner);
  assert(view(member)[0].signed && view(member)[0].supporting);
  assert.doesNotMatch(JSON.stringify(view(member)), /private-/);
  assert.doesNotMatch(JSON.stringify(view(owner)), /private-/);
  assert.equal(group.campaigns![0].revision, raw.revision);
  assert.equal(group.campaigns![0].updatedBy, raw.updatedBy);
  assert.equal(group.campaigns![0].updatedAt, raw.updatedAt);
  assert.deepEqual(groupUpdates(board, member, group.id, "reno", [], now), before);
  assert.equal(campaignViews(board, member, group.id, undefined, now)[0].supporters, 1);
  change(member, "support", no);
  change(member, "support", no);
  assert.equal(view(owner)[0].supporters, 0);
  assert.equal(view(owner)[0].signatures, 1);
}

{
  const { change, deny, view } = sample();
  for (const bad of [
    { target: "0" }, { target: "1000001" }, { target: "-1" }, { target: "1.2" }, { target: "2e2" },
    { deadline: "2031-01-14" }, { deadline: "2031-02-30" }, { deadline: "Jan 15" }, { goal: "too short" },
    { petition: "yes" }, { petition: "a".repeat(1201) }, { title: "short\u202espoof" }, { title: "ok" },
  ]) deny("invalid", owner, "create", { ...launch, ...bad });
  deny("unavailable", owner, "create", { ...launch, meeting: "/events/unknown" });
  deny("unavailable", owner, "create", { ...launch, ...plan }, catalog([]));
  deny("stale", owner, "create", { ...launch, ...plan, meetingDate: "2031-01-21" });
  change(owner, "create", { ...launch, deadline: "2031-01-15", petition: "", ...plan });
  deny("unavailable", member, "sign", yes);
  change(member, "support", yes);
  change(member, "rsvp", rsvp);
  const later = now + 60_000;
  assert(!view(member, catalog(), later)[0].active);
  deny("closed", member, "support", yes, catalog(), later);
  deny("closed", owner, "meeting", { meeting: "" }, catalog(), later);
  change(member, "support", no, catalog(), later);
  change(member, "rsvp", no, catalog([]), later);
  assert.equal(view(owner)[0].attending, 0);
  assert.equal(view(owner)[0].supporters, 0);
}

{
  const { view, change, deny, group } = sample();
  change(owner, "create", launch);
  const previous = view(member)[0].revision;
  change(owner, "meeting", plan, catalog(), now + 1);
  assert.equal(view(member)[0].meetingUpdatedAt, new Date(now + 1).toISOString());
  deny("stale", member, "support", { ...yes, revision: previous });
  deny("duplicate", owner, "meeting", plan);
  deny("stale", member, "rsvp", yes);
  deny("unavailable", member, "rsvp", rsvp, catalog([]));
  change(member, "rsvp", rsvp);
  change(member, "rsvp", rsvp);
  change(owner, "rsvp", rsvp);
  assert.equal(view(member)[0].attending, 2);
  assert.equal(view(member)[0].supporters, 0);
  assert(!view(member, catalog([]))[0].canRsvp);
  const rescheduled = { ...meeting, date: "2031-01-24" };
  const moved = catalog([rescheduled]);
  assert(view(member, moved)[0].needsConfirmation);
  assert(!view(member, moved)[0].going);
  assert.equal(view(owner, moved)[0].attending, 0);
  deny("stale", member, "rsvp", rsvp, moved);
  change(member, "rsvp", { ...yes, meetingDate: rescheduled.date }, moved);
  assert(view(member, moved)[0].going && !view(member, moved)[0].needsConfirmation);
  assert.equal(view(owner, moved)[0].attending, 1);
  change(owner, "meeting", { meeting: meeting.id, meetingDate: rescheduled.date }, moved);
  assert.deepEqual(group.campaigns![0].rsvps, [{ user: member.id, date: rescheduled.date }]);
  const second = { ...rescheduled, id: "event-2" };
  change(owner, "meeting", { meeting: second.id }, catalog([second]));
  assert.deepEqual(group.campaigns![0].rsvps, []);
  change(owner, "meeting", { meeting: "" });
  assert(!view(owner)[0].meeting);
}

{
  const { view, change, deny } = sample();
  change(owner, "create", { ...launch, ...plan });
  for (const action of ["sign", "support", "rsvp"]) change(member, action, rsvp);
  change(owner, "close");
  assert(!view(member)[0].active);
  for (const action of ["sign", "support", "rsvp"]) {
    deny("closed", member, action, rsvp);
    change(member, action, no);
  }
  assert(!view(owner)[0].signatures && !view(owner)[0].attending && !view(owner)[0].supporters);
  deny("invalid", owner, "outcome", { ...outcome, assessment: "caused" });
  deny("invalid", owner, "outcome", { ...outcome, note: "ok" });
  deny("unavailable", owner, "outcome", { ...outcome, decision: "other" });
  for (const date of ["2031-01-14", "2031-01-16"]) {
    deny("unavailable", owner, "outcome", outcome, catalog([], [{ ...decision, date }]));
  }
  change(owner, "outcome", outcome);
  assert.equal(view(member)[0].outcome?.assessment, outcome.assessment);
  assert.equal(view(member)[0].evidence.decision?.id, decision.id);
  assert.equal(view(member, catalog([], []))[0].evidence.decision, null);
  deny("duplicate", owner, "outcome", outcome);
  change(owner, "clear-outcome", {}, catalog([], []));
  assert(!view(owner)[0].outcome);
}

{
  const { board, group, manage, view, change, deny } = sample();
  change(owner, "create", { ...launch, ...plan });
  for (const action of ["sign", "support", "rsvp"]) change(owner, action, rsvp);
  const oldMemberForm = view(member)[0].revision;
  manage(member, "leave");
  manage(member, "join");
  deny("stale", member, "sign", { ...yes, revision: oldMemberForm });
  delete group.alerts;
  const oldOwnerForm = view(owner)[0].revision;
  manage(owner, "leave");
  assert.deepEqual(view(owner), []);
  deny("restricted", owner, "close");
  assert(view(member)[0].owner);
  manage(owner, "join");
  deny("stale", owner, "support", { ...yes, revision: oldOwnerForm });
  const rejoined = view(owner)[0];
  assert(!rejoined.owner && !rejoined.signed && !rejoined.supporting && !rejoined.going);
  assert(!rejoined.supporters && !rejoined.signatures && !rejoined.attending);
  deny("restricted", mod, "remove");
  change(member, "flag");
  change(member, "flag");
  assert.equal(group.campaigns![0].flags.length, 1);
  assert.deepEqual(flaggedCampaigns(board, member), []);
  assert.doesNotMatch(JSON.stringify(flaggedCampaigns(board, mod)), /private-|rsvps|supporters|signatures/);
  assert.equal(flaggedCampaigns(board, mod).length, 1);
  deny("restricted", owner, "remove");
  change(mod, "remove");
  assert.deepEqual(view(member), []);
  change(member, "create", launch);
  manage(owner, "flag-group");
  manage(mod, "hide-group");
  assert(!group.campaigns);
}

{
  const { change, deny } = sample();
  for (let i = 0; i < 6; i++) change(owner, "create", { ...launch, title: "Crossing " + i });
  deny("limit", owner, "create", launch);
  const later = now + 3_600_001;
  for (let i = 6; i < 12; i++) change(owner, "create", { ...launch, title: "Crossing " + i }, catalog(), later);
  deny("limit", owner, "create", launch, catalog(), later + 3_600_001);
}
console.log("Campaign permissions, private commitments, deadlines, meeting changes, evidence and moderation passed.");
