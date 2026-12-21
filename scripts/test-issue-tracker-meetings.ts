import assert from "node:assert/strict";
import { projectMeetings } from "../lib/ai/meeting-index";
import { publicRollCall } from "../lib/organizing/sources";
import { meetingRecords, projectMeetingRecords } from "../lib/issue-tracker/meetings";
import { topicById, topics, type Topic } from "../lib/issue-tracker/topics";

const today = Date.parse("2026-12-21T07:59:00Z"); // Still Dec 20 in Nevada.
const after = Date.parse("2026-12-21T08:00:00Z");
const city = topicById("carson-data-centers")!;
const county = topicById("washoe-surveillance")!;
const body = { id: "b", level: "city", name: "Board of Supervisors", jurisdiction: "Carson City, NV",
  active: true, seed_source_id: "carson-city-board-of-supervisors" };
const agenda = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=9999";
const meeting = { id: "meeting-docket", governing_body: body.name, public_body_id: body.id,
  jurisdiction: body.jurisdiction, meeting_date: "2026-12-20", title: body.name, agenda_url: agenda,
  ingestion_status: "parsed", review_status: "approved" };
const proposal = { id: "topic", title: "For possible action on a data center proposal", meeting_id: meeting.id,
  source_url: agenda, item_number: "6.a", source_page: 2, parser_status: "parsed", confidence_score: 0.95,
  source_document_type: "agenda", source_text: "DO NOT EXPOSE" };
function fixture(event = {}, item = {}) {
  const { calendar } = projectMeetings({ bodies: [body], events: [{ ...meeting, ...event }], actions: [], votes: [],
    items: [{ ...proposal, ...item }, { ...proposal, ...item, id: "copy" }] });
  return { calendar, votes: [], aliases: new Map<string, string>() };
}
const active = fixture();
const entry = projectMeetingRecords(city, active, today);
assert.ok(entry.available && entry.agendasAvailable && !entry.votesAvailable);
assert.equal(entry.items.length, 1);
const event = entry.items[0];
assert.equal(event.kind, "upcoming");
assert.equal(event.day, "2026-12-20");
assert.equal(event.reference, "6.a");
assert.match(event.detail, /Listed for consideration/);
assert.equal(event.href, "/events/meeting-docket?communityId=carson-city");
assert.equal(event.sourceUrl, agenda);
assert.doesNotMatch(JSON.stringify(entry), /DO NOT EXPOSE|approved|scheduled vote/i);
const past = projectMeetingRecords(city, active, after).items[0];
assert.equal(past.kind, "agenda");
assert.equal(past.id, event.id);
assert.match(past.detail, /does not establish a decision/);
const moved = projectMeetingRecords(city, fixture({ meeting_status: "rescheduled", meeting_date: "2027-01-15" }), after);
assert.match(moved.items[0].detail, /Rescheduled/);
assert.notEqual(moved.items[0].id, event.id);
for (const other of ["reno", "washoe-county", "unknown"])
  assert.equal(projectMeetingRecords({ ...city, communityId: other }, active, today).available, false);
assert.equal(projectMeetingRecords(city, active, Number.NaN).available, false);
for (const blocked of [
  fixture({ private: true }), fixture({ ingestion_status: "needs_review" }), fixture({ review_status: "pending" }),
  fixture({ agenda_url: null }), fixture({ meeting_status: "cancelled" }), fixture({ title: "Meeting postponed" }),
  fixture({ agenda_url: "https://unregistered.example/file.pdf" }, { source_url: "https://unregistered.example/file.pdf" }),
  fixture({}, { confidence_score: 0.3 }), fixture({}, { item_type: "public_comment" }), fixture({}, { private: true }),
  fixture({}, { source_document_type: "minutes" }), fixture({}, { source_url: agenda+"1" }),
  fixture({}, { parser_status: "needs_review" }), fixture({ title: proposal.title }, { title: "For possible action on road work" }),
  { ...active, calendar: [...active.calendar, ...active.calendar] },
  { ...active, calendar: active.calendar.map(row => ({ ...row, jurisdiction: "Carson City School District, NV" })) },
  ...["Review of a data center", "Withdrawn public hearing on data center", "Approve minutes of data center hearing",
      "Discussion only on data center approval", "Possibly approve metadata centers", "Consider data center \u202e hidden",
      "Consider case MPR-2026-0075-02"].map(title => fixture({}, {title})),
]) assert.deepEqual(projectMeetingRecords(city, blocked, today).items, []);

const filing = (text:string, topic: Topic = city) =>
  projectMeetingRecords(topic, fixture({}, { title: "Consider " + text }), today).items.length;
assert.equal(filing("MPR-2026-0075"), 1);
const street = { ...city, terms: ["25300205"] };
assert.equal(filing("Contract No. 25300205", street), 1);
for (const text of ["Ordinance No. 25300205", "Contract 25300205-01", "$25300205", "Contract 253002056"])
  assert.equal(filing(text, street), 0);
const file = { ...county, communityId: city.communityId };
assert.equal(filing("File 24-0783", file), 1);
for (const text of ["File 24-07834", "Ordinance A-24-0783", "File 24-0783-1", "Taxonomy", "File 24 0783", "File 24-0783.1", "File 24-0783,100", "File 24-0783/1"])
  assert.equal(filing(text, file), 0);

// A dissent-only record cannot assign other members a position from the tally.
const release = projectMeetings({ events: [], bodies: [], items: [], votes: [], actions: [] });
const named = release.votes.filter(v => v.jurisdiction === "Washoe County, NV" && v.date === "2026-11-13" && v.item === "5");
assert.equal(named.length, 2);
const election = { ...county, terms: ["general election canvass"] };
const calls = projectMeetingRecords(election, { ...release, votes: [...named, ...named] }, today);
assert.equal(calls.items.length, 1);
assert.ok(!calls.agendasAvailable && calls.votesAvailable);
assert.equal(calls.items[0].kind, "vote");
assert.match(calls.items[0].detail, /Clark \(No\), Herman \(No\)/);
assert.doesNotMatch(calls.items[0].detail, /\(Yes\)/);
assert.match(calls.items[0].href, /^\/decisions\/rollcall-[a-f0-9]{64}\?communityId=washoe-county$/);
assert.equal(calls.items[0].sourceUrl, named[0].sourceUrl);
assert.deepEqual(projectMeetingRecords(election, release, Date.parse("2026-11-12T22:00:00Z")).items, []);
for (const patch of [{ vote: "Yes" as const }, { tally: "3–1" }, { meetingId: "meeting-other" }]) {
  assert.deepEqual(projectMeetingRecords(election, { ...release, votes: [...named, { ...named[0], ...patch }] }, today).items, []);
}
assert.deepEqual(projectMeetingRecords({ ...election, communityId: "reno" }, release, today).items, []);
const verified = projectMeetingRecords(topicById("carson-water-treatment")!, release, today);
assert.ok(verified.items.some(e => e.kind === "vote" && e.day === "2026-10-01" && e.reference === "15.b"));

async function runtime() {
  for (const topic of topics) {
    const result = await meetingRecords(topic);
    assert.ok(result.items.every(i => i.href.endsWith("?communityId=" + topic.communityId) && i.sourceUrl.startsWith("https://")));
    for (const event of result.items.filter(item => item.kind === "vote")) {
      const call = publicRollCall(event.href.split("?")[0].split("/").at(-1)!);
      assert.ok(call);
      assert.equal(call.title, event.title);
      assert.equal(call.date, event.day);
      assert.equal(call.minutes, event.sourceUrl);
      for (const [name, choice] of call.choices) assert.ok(event.detail.includes(name + " (" + choice + ")"));
    }
  }
  console.log("Tracker meeting scope, source binding, docket matching, local dates, agenda status and named votes passed.");
}
void runtime();
