import assert from "node:assert/strict";
import { board, boardActions } from "../lib/officials/carson-board";
import { projectMeetings, type MeetingFiles } from "../lib/ai/meeting-index";
import { searchAgendas, searchVotes, meetingCoverage } from "../lib/ai/meetings";

const coverage = meetingCoverage();
for (const name of ["agendas", "votes"] as const) {
  assert.equal(coverage[name], coverage.jurisdictions.reduce((sum, row) => sum + row[name], 0));
}
const votes = searchVotes({ official: "GIOMI", jurisdiction: "carson-city-nv" });
assert.equal(votes.records.length, 10);
assert.ok(votes.truncated);
assert.ok(votes.records.every(v => v.official === "Stacey Giomi" && v.sourceUrl.endsWith("#page=" + v.page)));
const { meetingId, agendaUrl } = votes.records[0];
assert.equal(searchAgendas({ meetingId }).records[0]?.agendaUrl, agendaUrl);
assert.ok(searchVotes({ meetingId }).records.every(v => v.meetingId === meetingId));
assert.equal(searchVotes({ limit: 1000 }).records.length, 20);
assert.equal(searchVotes({ official: "unknown" }).total, 0);
assert.ok(searchVotes({ query: "no", limit: 20 }).records.every(v => v.vote === "No"));
assert.equal(searchAgendas({ meetingId: "../private" }).total, 0);
assert.ok(searchAgendas({ jurisdiction: "Washoe" }).records.every(a => a.jurisdiction === "Washoe County, NV"));
for (const query of ["2026-11-05", "2026-11", "2026-05-07"]) {
  const selected = searchVotes({ query, jurisdiction: "Carson", limit: 20 });
  assert(selected.records.length && selected.records.every(row => row.date.startsWith(query)));
  assert(searchAgendas({ query, limit: 20 }).records.every(row => row.date.startsWith(query)));
}
assert.equal(searchVotes({ query: "2026-11-31" }).total, 0);
const washoe = searchVotes({ jurisdiction: "Washoe County", query: "2026-11-13 canvass" });
assert.deepEqual(washoe.records.map(v => [v.official, v.vote]), [["Clark", "No"], ["Herman", "No"]]);
assert.ok(washoe.records.every(v => v.sourceUrl.includes("?M=M") && v.recordingUrl?.startsWith("https://washoe-nv.granicus.com/")));
assert.match(washoe.note, /dissenters/);

// One agenda for two boards. An issue with the other board's minutes does not
// invalidate this board's votes, and the other board's document cannot replace them.
const calls = board.flatMap(person => boardActions(person)).filter(c => c.date === "2026-09-03");
assert(calls.length > 0);
const jointBody = { id: "joint", name: "Board of Supervisors and Board of Health", level: "city", active: true,
  jurisdiction: "Carson City, NV", seed_source_id: "carson-city-board-of-supervisors" };
const supervisors = { body: "Board of Supervisors", url: calls[0].source.split("#")[0], approvalConflict: false };
const health = { body: "Board of Health", url: supervisors.url.replace(/doc_id=.+$/, "doc_id=abcd"), approvalConflict: true };
function jointSession(documents: object[], status = "listed") {
  const meeting = { id: "meeting-joint", title: jointBody.name, public_body_id: jointBody.id, meeting_status: status,
    governing_body: jointBody.name, jurisdiction: jointBody.jurisdiction, agenda_url: calls[0].agendaUrl,
    meeting_date: calls[0].date, minutes_url: supervisors.url, minutes_documents: documents };
  return projectMeetings({ bodies: [jointBody], events: [meeting], actions: [], items: [], votes: [] })
    .votes.filter(v => v.agendaUrl === meeting.agenda_url);
}
const joined = jointSession([health, supervisors]);
assert.equal(joined.length, calls.length);
assert(joined.every(v => v.meetingId === "meeting-joint" && v.body === supervisors.body));
assert.equal(jointSession([health, supervisors], "cancelled").length, 0);
for (const docs of [
  [{ ...health, url: supervisors.url, approvalConflict: false }],
  [{ ...supervisors, approvalConflict: true }, { ...health, approvalConflict: false }],
  [{ ...supervisors, url: health.url }], [{ ...supervisors, private: true }],
  [supervisors, { ...supervisors, url: health.url }], [supervisors, { ...supervisors, approvalConflict: true }],
]) assert.equal(jointSession(docs).length, 0);

// Exercise the next release with an approved named vote without adding a
// synthetic fixture to the live catalog or writing generated files.
const body = { id: "body", name: "Council", jurisdiction: "Reno, NV", level: "city", seed_source_id: "reno-city-council", active: true };
const agenda = "https://reno.primegov.com/Public/CompiledDocument?meetingTemplateId=1&compileOutputType=1";
const minutes = "https://reno.primegov.com/Public/CompiledDocument?meetingTemplateId=2&compileOutputType=1";
const event = { id: "meeting-sample", public_body_id: body.id, governing_body: body.name, jurisdiction: body.jurisdiction,
  meeting_date: "2026-06-15T02:30:00Z", title: "Council meeting", agenda_url: agenda, minutes_url: minutes,
  source_local_paths: ["PRIVATE"], vote_results: [{ vote_text: "PRIVATE" }] };
const topic = { id: "topic", meeting_id: event.id, title: "Review transit service", item_number: "1",
  source_url: minutes, parser_status: "parsed", source_document_type: "minutes", confidence_score: 0.9, source_text: "PRIVATE" };
// A duplicate "Name, " calendar import may carry additional public agenda items.
const aliasBody = { ...body, id: "alias-body", name: "Name, Council" };
const aliasEvent = { ...event, id: "meeting-alias", public_body_id: aliasBody.id, governing_body: aliasBody.name };
const otherBody = { ...body, id: "other-body", name: "Board of Health" };
const otherEvent = { ...event, id: "meeting-other", public_body_id: otherBody.id, governing_body: otherBody.name };
const duplicate = projectMeetings({
  bodies: [aliasBody, body, otherBody], events: [aliasEvent, event, otherEvent], actions: [], votes: [],
  items: [event.id, aliasEvent.id].map(meeting_id => ({ ...topic, meeting_id, source_url: agenda, source_document_type: "agenda" })),
});
assert.equal(duplicate.aliases.get(aliasEvent.id), event.id);
assert.deepEqual(duplicate.agendas.filter(a => a.agendaUrl === agenda).map(a => [a.meetingId, a.items.length]),
  [[event.id, 1], [otherEvent.id, 0]]);

const action = { meeting_id: event.id, topic_item_id: topic.id, action_type: "VOTE_YES", official_id: "officer",
  official_name_raw: "Reviewed Official", source_url: minutes, confidence: 0.9, review_status: "approved" };
const vote = { meeting_id: event.id, meeting_item_id: topic.id, action_type: action.action_type, vote: "yes",
  official_id: action.official_id, official_name: "PRIVATE", evidenceType: "inline_named_vote", review_status: "parsed_named_vote",
  source_url: minutes, source_page: 8, source_snippet: "PRIVATE" };
function sample(changes: Partial<MeetingFiles> = {}) {
  const data = projectMeetings({ bodies: [body], events: [event], actions: [action], votes: [vote, vote],
    items: [topic, { ...topic, id: "proposal", source_url: agenda, source_document_type: "agenda" }], ...changes });
  return { votes: data.votes.filter(v => v.meetingId === event.id), agendas: data.agendas.filter(a => a.meetingId === event.id) };
}
const projected = sample();
assert.equal(projected.agendas[0].date, "2026-06-14");
assert.equal(projected.agendas[0].items.length, 1);
assert.equal(projected.votes.length, 1);
assert.equal(projected.votes[0].official, action.official_name_raw);
assert.equal(projected.votes[0].sourceUrl, minutes);
assert.doesNotMatch(JSON.stringify(projected), /PRIVATE|source_text|official_id|source_local_paths/);
for (const changes of [
  { actions: [] }, { actions: [{ ...action, needs_review: true }] },
  { actions: [{ ...action, review_status: "pending" }] }, { actions: [{ ...action, confidence: 0.1 }] },
  { actions: [action, { ...action, action_type: "VOTE_NO" }] }, { actions: [{ ...action, source_url: agenda }] },
  { events: [{ ...event, meeting_status: "cancelled" }] }, { events: [{ ...event, minutes_url: null }] },
  { items: [{ ...topic, source_url: agenda }] }, { items: [{ ...topic, parser_status: "partially_parsed" }] },
  { items: [{ ...topic, confidence_score: 0.2 }] }, { items: [{ ...topic, item_type: "public_comment" }] },
  { votes: [{ ...vote, official_id: null }] }, { votes: [{ ...vote, needs_roll_call_review: true }] },
  { votes: [{ ...vote, review_status: "unmatched" }] }, { votes: [{ ...vote, vote: "absent" }] },
  ...["motion_mover", "aggregate_full_roster_match", "unanimous_with_attendance_roster"].map(evidenceType =>
    ({ votes: [{ ...vote, evidenceType }] })),
]) assert.equal(sample(changes).votes.length, 0);
for (const agenda_url of ["https://example.org/", agenda + "&token=value", agenda.replace("https:", "http:"),
  agenda.replace("reno.primegov.com", "bcnv.primegov.com"), "https://reno.primegov.com/private/export.pdf",
  "https://user:pass@reno.primegov.com/file", "https://reno.primegov.com/api/v2/PublicPortal/ListArchivedMeetings"]) {
  assert.equal(sample({ events: [{ ...event, agenda_url }] }).agendas.length, 0);
}
// A registered city with no hard-coded publisher can publish new agendas and
// roll calls on its own site. No extra site registration is needed in the AI layer.
const newBody = { ...body, seed_source_id: "fallon-city-council", jurisdiction: "Fallon, NV" };
const agendaPdf = "https://www.fallonnevada.gov/documents/agenda.pdf";
const minutesPdf = "https://www.fallonnevada.gov/documents/minutes.pdf";
const local = { ...event, jurisdiction: newBody.jurisdiction, agenda_url: agendaPdf, minutes_url: minutesPdf };
const firstParty = sample({ bodies: [newBody], events: [local], items: [{ ...topic, source_url: minutesPdf }],
  actions: [{ ...action, source_url: minutesPdf }], votes: [{ ...vote, source_url: minutesPdf }] });
assert.equal(firstParty.agendas[0].agendaUrl, agendaPdf);
assert.equal(firstParty.votes[0].sourceUrl, minutesPdf);
for (const change of [{ seed_source_id: "unknown" }, { seed_source_id: "reno-city-council" }, { active: false }, { level: "county" }]) {
  assert.equal(sample({ bodies: [{ ...newBody, ...change }], events: [local] }).agendas.length, 0);
}
for (const agenda_url of [agendaPdf + "?token=abc", agendaPdf + "#private", agendaPdf.replace(".pdf", ".html"),
  agendaPdf.replace("www.", "unregistered."), agendaPdf.replace(".gov/", ".gov.example/"), agenda,
  "https://www.fallonnevada.gov/../private.pdf", "https://www.fallonnevada.gov/%2Fprivate.pdf"]) {
  assert.equal(sample({ bodies: [newBody], events: [{ ...local, agenda_url }] }).agendas.length, 0);
}
const school = { ...body, seed_source_id: "carson-city-school-district", level: "school", jurisdiction: "Carson City School District, NV" };
assert.equal(sample({ bodies: [school], events: [{ ...event, jurisdiction: school.jurisdiction,
  agenda_url: "https://drive.google.com/example.pdf" }] }).agendas.length, 0);
for (const changes of [{ private: true }, { meeting_category: "parent_organization" }, { source_method: "manual_fixture" },
  { jurisdiction: "Another city" }, { public_body_id: "unknown" }]) {
  assert.deepEqual(sample({ events: [{ ...event, ...changes }] }), { votes: [], agendas: [] });
}
console.log("AI agenda and vote coverage, attribution, public sources, privacy and limits passed.", coverage.agendas, coverage.votes);
