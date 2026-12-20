import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectMeetings, type MeetingFiles } from "../lib/ai/meeting-index";
import { officeRecords, projectOfficeRecords, recordOfficial, recordOfficials } from "../lib/credibility/records";

const official = (name: string) => recordOfficials.find(person => person.name === name)!;
const white = official("Maurice White");
const hill = official("Alexis Hill");
const garcia = official("Mariluz Garcia");
const mayor = official("Lori Bagwell");
for (const person of recordOfficials) {
  assert.equal(recordOfficial(person), person);
  assert.equal(recordOfficial({ ...person, id: person.aliasId }), person);
  assert(!recordOfficial({ ...person, jurisdictionName: "Other County" }));
  assert(!recordOfficial({ ...person, officeTitle: "Other office" }));
  assert(!recordOfficial({ ...person, id: "another-person" }));
  assert(!recordOfficial({ ...person, name: person.name.split(" ").at(-1)! }));
}
assert.equal(recordOfficial({ ...white, name: 'Maurice "Mo" White', officeTitle: "Carson City Supervisor Ward 2" }), white);
assert.equal(recordOfficial({ ...garcia, officeTitle: "Washoe County Commissioner District 3" }), garcia);
assert(!recordOfficial({ ...hill, id: garcia.aliasId }));
assert.deepEqual(officeRecords({ ...white, id: mayor.id }), []);

const empty: MeetingFiles = { bodies: [], events: [], items: [], votes: [], actions: [] };
const through = "2026-12-31";
const archive = projectOfficeRecords(projectMeetings(empty), through);
const find = (name: string, id: string) => archive.get(official(name).id)?.find(row => row.id === id);
const example = find(white.name, "carson-2943-4")!;
assert.equal(example.vote, "No");
assert.equal(example.date, "2026-10-01");
assert.equal(find("Stacey Giomi", example.id)?.role, "Moved");
assert.equal(find("Curtis Horton", example.id)?.role, "Seconded");
assert.equal(find("Lisa Schuette", example.id)?.vote, "Yes");
assert.ok(archive.get(mayor.id)?.some(v => v.vote === "Abstained"));
assert.equal(find(hill.name, "washoe-26-0113")?.role, "Seconded");
assert.equal(find(garcia.name, "washoe-26-0113")?.role, "Moved");
assert.equal(find(garcia.name, "washoe-26-0113")?.vote, null);
const canvass = "washoe-301871-5";
assert.equal(find("Jeanne Herman", canvass)?.vote, "No");
assert.equal(find("Michael Clark", canvass)?.vote, "No");
assert.equal(find(hill.name, canvass)?.vote, null);
assert(!find(hill.name, "washoe-303785-9")); // provisional recording, pending minutes
for (const rows of archive.values()) {
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  assert(rows.every((row, i) => (row.vote || row.role) && row.source.startsWith("https://") && row.item &&
    (!i || row.date <= rows[i - 1].date)));
}

// A new meeting release can add records without adding them to an archive.
// This synthetic fixture never touches the actual generated data directory.
const body = { id: "city", name: "Board of Supervisors", jurisdiction: "Carson City, NV", level: "city",
  seed_source_id: "carson-city-board-of-supervisors", active: true };
const minutes = "https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=7777&doc_id=aaaa7777-3d2c-11f1-ae93-000000000000";
const meeting = { id: "meeting-sample", public_body_id: body.id, governing_body: body.name,
  jurisdiction: body.jurisdiction, meeting_date: "2026-10-23", title: "Carson City", minutes_url: minutes };
const topic = { id: "topic", meeting_id: meeting.id, title: "Water treatment financing", item_number: "13.a",
  source_url: minutes, parser_status: "parsed", source_document_type: "minutes", confidence_score: 0.9, source_text: "PRIVATE" };
const action = { meeting_id: meeting.id, topic_item_id: topic.id, action_type: "VOTE_YES", official_id: mayor.id,
  official_name_raw: mayor.name, source_url: minutes, confidence: 0.9, review_status: "approved" };
const vote = { meeting_id: meeting.id, meeting_item_id: topic.id, action_type: action.action_type, vote: "yes",
  official_id: mayor.id, official_name: "PRIVATE", evidenceType: "inline_named_vote", review_status: "parsed_named_vote",
  source_url: minutes, source_page: 8, source_snippet: "PRIVATE" };
const moved = { ...action, action_type: "MOTION_MADE" };
const sample = { bodies: [body], events: [meeting], items: [topic], actions: [action], votes: [vote] };
function rows(changes: Partial<MeetingFiles> = {}, day = through) {
  const projected = projectOfficeRecords(projectMeetings({ ...sample, ...changes }), day);
  return projected.get(mayor.id)!.filter(r => r.source === minutes);
}
const [one] = rows();
assert.equal(one.vote, "Yes");
assert.equal(one.page, 8);
assert.equal(one.role, null);
assert.doesNotMatch(JSON.stringify(one), /PRIVATE|official_id|source_text|source_snippet/);
assert.deepEqual(rows({ votes: [vote, vote] }), [one]);
assert.equal(rows({ actions: [action, moved] })[0].role, "Moved");
assert.equal(rows({ actions: [moved] })[0].vote, null);
assert.equal(rows({ actions: [{ ...moved, action_type: "MOTION_SECONDED" }] })[0].role, "Seconded");
assert.deepEqual(rows({}, "2026-10-22"), []);
for (const changes of [
  { votes: [] }, { actions: [] }, { actions: [{ ...action, needs_review: true }] },
  { actions: [{ ...action, review_status: "pending" }] }, { actions: [{ ...action, official_name_raw: "Bagwell" }] },
  { actions: [{ ...action, source_url: "https://wrong.invalid/" }] }, { actions: [{ ...moved, confidence: 0.55 }] },
  { actions: [moved, { ...moved, official_id: white.id, official_name_raw: white.name }] },
  { actions: [action, { ...action, action_type: "VOTE_NO" }] },
  { votes: [vote, { ...vote, action_type: "VOTE_NO", vote: "no" }] },
  { votes: [{ ...vote, inference_rule: "full_roster" }] },
  { votes: [{ ...vote, evidenceType: "unanimous_with_attendance_roster" }] },
  { votes: [{ ...vote, private: true }] }, { events: [{ ...meeting, meeting_status: "cancelled" }] },
  { items: [{ ...topic, source_document_type: "agenda" }] }, { items: [{ ...topic, parser_status: "needs_review" }] },
  { actions: [{ ...moved, official_id: hill.id, official_name_raw: hill.name }] },
]) assert.deepEqual(rows(changes), []);

const conflict = projectMeetings({ ...empty, bodies: [body], events: [{ ...meeting, meeting_date: example.date,
  agenda_url: example.agendaUrl, minutes_documents: [{ body: body.name, approvalConflict: true, url: example.source.split("#")[0] }] }] });
assert(!projectOfficeRecords(conflict, through).get(white.id)?.some(row => row.id === example.id));

const initial = process.cwd();
const temp = mkdtempSync(join(tmpdir(), "civic-record-refresh-"));
try {
  process.chdir(temp);
  mkdirSync("data/generated", { recursive: true });
  const put = (name: string, data: unknown) => writeFileSync("data/generated/" + name + ".json", JSON.stringify(data));
  put("events-runtime", sample.events);
  put("public-meeting-bodies", sample.bodies);
  put("public-meeting-items-runtime", sample.items);
  put("public-meeting-votes", sample.votes);
  put("officials-runtime", []);
  const current = () => officeRecords(mayor).find(row => row.id === one.id);
  assert(!current());
  put("officials-runtime", sample.actions);
  assert.deepEqual(current(), one);
  put("officials-runtime", []);
  assert(!current());
} finally {
  process.chdir(initial);
  rmSync(temp, { recursive: true, force: true });
}
console.log("Named choices, motion roles, directory aliases, source conflicts and release refresh passed.");
