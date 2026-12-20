import assert from "node:assert/strict";
import { meetingIndex } from "../lib/ai/meetings";
import { campaignRecords, projectCampaignRecords } from "../lib/organizing/campaign-records";
import { eventSourceId, meetingSources } from "../lib/organizing/sources";

type Data = Parameters<typeof projectCampaignRecords>[1];
const area = "washoe-county";
const launch = "2027-02-11T01:00:00Z"; // Still February 10 in Nevada.
const later = Date.parse("2027-02-14T12:00:00Z");
const meeting = {
  meetingId: "meeting-washoe-1", jurisdiction: "Washoe County, NV", body: "Board of County Commissioners",
  date: "2027-02-11", title: "Commission meeting", status: "listed", items: [], agendaUrl: null,
  url: "https://www.directyourdemocracy.com/events/meeting-washoe-1",
};
const vote: Data["votes"][number] = {
  ...meeting, item: "3", title: "Improve park access", page: 2, official: "Member A",
  vote: "Yes", sourceUrl: "https://washoe-nv.legistar.com/minutes.pdf#page=2", tally: "4-1",
};
const second = { ...vote, official: "Member B", vote: "No" } as const;
const published = { calendar: [meeting], votes: [vote, second], aliases: new Map<string, string>() };
const records = (changes: Partial<Data> = {}, now = later) =>
  projectCampaignRecords(area, { ...published, ...changes }, now);

const opening = records({}, Date.parse(launch));
const event = opening.events[0];
assert.deepEqual(opening.events, meetingSources(area, published, "2027-02-10"));
assert.equal(opening.decisions.length, 0);
const ref = { started: launch, event: event.id, eventDate: event.date };
assert(opening.resolve(ref).upcoming);
assert.equal(opening.resolve(ref).matches.length, 0);
const current = records();
const decision = current.decisions[0];
assert.equal(current.decisions.length, 1);
assert.deepEqual(current.events, []);
assert.match(decision.href, /^\/decisions\/rollcall-[a-f0-9]{64}$/);
const linked = { ...ref, decision: decision.id };
const past = current.resolve(linked);
assert.deepEqual(past, { upcoming: false, changed: false, event, decision, choices: [decision], matches: [decision] });
assert.doesNotMatch(JSON.stringify(past), /Member A|legistar|sourceUrl/);
assert.equal(current.resolve({ ...linked, started: "2027-02-12" }).decision, null);
assert.equal(current.resolve({ ...linked, started: "2027-02-12" }).event, null);
assert.equal(current.resolve({ ...linked, started: "2027-02-12" }).matches.length, 0);
assert.equal(current.resolve({ ...linked, started: "invalid" }).event, null);
assert.equal(current.resolve({ ...linked, started: "2030-02-12" }).choices.length, 0);
assert.equal(current.resolve({ ...linked, event: "/events/" + meeting.meetingId }).event, null);
assert.equal(current.resolve({ ...linked, decision: decision.href }).decision, null);
assert.equal(projectCampaignRecords("reno", published, later).resolve(linked).choices.length, 0);
assert.equal(projectCampaignRecords("reno", published, later).resolve(linked).event, null);
assert.equal(records({}, Number.NaN).unavailable, true);

// A date change requires fresh attendance intent. An agenda posted later
// changes the record detail, without invalidating the unchanged date.
const moved = { ...meeting, status: "rescheduled", date: "2027-02-16" };
const revised = records({ calendar: [moved] }).resolve(linked);
assert.equal(revised.event?.date, moved.date);
assert(revised.changed && revised.upcoming);
assert.equal(revised.decision, null);
assert.deepEqual(revised.matches, []);
const agenda = records({ calendar: [{ ...meeting, agendaUrl: "https://washoe-nv.legistar.com/agenda.pdf" }] });
assert.equal(agenda.resolve(ref).changed, false);
assert.match(agenda.resolve(ref).event!.detail, /Agenda available/);
for (const status of ["cancelled", "postponed", "withdrawn"]) {
  const gone = records({ calendar: [{ ...meeting, status }] }).resolve(linked);
  assert.equal(gone.event, null);
  assert.equal(gone.upcoming, false);
  assert.equal(gone.decision, null);
  assert.deepEqual(gone.matches, []);
}
assert.equal(records({ calendar: [meeting, moved] }).resolve(linked).event, null);
assert.equal(records({ votes: [] }).resolve(linked).decision, null);
assert.equal(records({ calendar: [] }).resolve(linked).event, null);

// Matching dates, titles and documents cannot turn a different meeting into
// an automatic match. Reviewed aliases can, with date and body checks intact.
const previous = "meeting-former-id";
const other = { ...vote, meetingId: previous };
const aliases = new Map([[previous, meeting.meetingId]]);
assert.deepEqual(records({ votes: [other] }).resolve(linked).matches, []);
assert.deepEqual(records({ votes: [other], aliases }).resolve(linked).matches, [decision]);
const old = { ...linked, event: eventSourceId(previous) };
assert.deepEqual(records({ aliases }).resolve(old).matches, [decision]);
assert.equal(records().resolve(old).event, null);
assert.equal(records({ aliases, votes: [{ ...other, body: "Other body" }] }).decisions.length, 0);
assert.equal(records({ votes: [{ ...vote, jurisdiction: "Carson City, NV" }] }).decisions.length, 0);
for (const conflict of [{ ...vote, vote: "No" as const }, { ...second, tally: "3-2" }, other]) {
  const disputed = records({ votes: [vote, conflict] }).resolve(linked);
  assert.deepEqual(disputed.matches, []);
  assert.equal(disputed.decision, null);
}

// Moving past the ordinary picker limit alone never drops a valid reference.
const additional = Array.from({ length: 32 }, (_, i) => ({ ...meeting, meetingId: "meeting-extra-" + i }));
const many = { ...published, calendar: [...additional, meeting],
  votes: [...additional.map((row, i) => ({ ...vote, meetingId: row.meetingId, title: "Another action " + i })), vote] };
assert.equal(meetingSources(area, many, event.date).length, 48);
assert.equal(records(many, Date.parse(launch)).events.length, 33);
assert.equal(records(many).resolve(linked).choices.length, 33);
assert.deepEqual(records(many).resolve(linked).matches, [decision]);
assert.deepEqual(records(many).resolve(linked).decision, decision);

// The historical Washoe canvass has named dissents only. Its public page can
// be cited manually without claiming it followed a particular calendar event.
const release = meetingIndex();
const historic = campaignRecords(area, Date.parse("2026-11-14T12:00:00Z"));
const canvass = meetingSources(area, release, "2026-11-13").find(row => row.kind === "decision" && row.date === "2026-11-13")!;
assert(canvass);
const manual = historic.resolve({ started: "2026-11-01", decision: canvass.id });
assert.deepEqual(manual.decision, canvass);
assert.deepEqual(manual.matches, []);
assert.equal(historic.resolve({ started: "2026-11-14", decision: canvass.id }).decision, null);
console.log("Campaign evidence passed for dates, scope, notices, withdrawals, rescheduling, aliases, conflicts and archive links.");
