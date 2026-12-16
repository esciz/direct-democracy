import assert from "node:assert/strict";
import { calendarBody, calendarMeetings, calendarPreviews, carsonCalendarName } from "../lib/public-meetings/carson-calendar-labels";
import { validateWording, wordingKey } from "../lib/public-meetings/brief-wording";
import { describeMeetingItem, groupMeetingExcerpts, meetingHighlights } from "../lib/public-meetings/meeting-brief";
import type { PublicBodyRecord, PublicMeetingRecord, PublicMeetingItemRecord } from "../lib/public-meetings/types";

const board = "Board of Supervisors";
const name = "Name, " + board;
const seed = "carson-city-board-of-supervisors";
const body = { name, id: "body-" + seed + "-name-board", seed_source_id: seed } as PublicBodyRecord;
assert.equal(calendarBody(body).name, board);
assert.equal(calendarBody({ ...body, id: "unrelated", seed_source_id: "another" }).name, name);
assert.equal(carsonCalendarName("Street Name, Planning Commission"), "Street Name, Planning Commission");
const record = { id: "meeting-" + seed + "-name-board", public_body_id: body.id, title: name + " - Regular meeting",
  meeting_summary: name + " meeting record discovered from the official Carson City Granicus calendar." } as PublicMeetingRecord;
const [clean] = calendarMeetings([record]);
assert.equal(clean.id, record.id);
assert.equal(clean.title, board + " - Regular meeting");
assert(!clean.meeting_summary?.includes("Name,"));
assert.equal(record.title, name + " - Regular meeting");

const district = { id: "meeting-carson-city-school-district-2026-10-27-30f232b82cd7", meeting_date: "2026-10-28T01:00:00.000Z",
  public_body_id: "body-carson-city-school-district-carson-city-school-district-board-of-trustees",
  packet_url: "https://drive.google.com/uc?export=download&id=198CbIzzCF7FMGR1OwpujVvA2iKmT9uzJ",
  source_urls: [], title: "District board" } as unknown as PublicMeetingRecord;
const old = { ...district, id: "meeting-carson-city-school-district-2027-10-27-ec97ca687e63", meeting_date: "2027-10-27", packet_url: null, agenda_url: "https://drive.google.com/uc?export=download&id=1TaRZ7iBmQKie72VTC3yuHOw6_Fd3MrzG" };
const previews = calendarPreviews([
  { meeting_id: record.id, title: record.title, body_name: name, summary: record.meeting_summary, agenda_url: null },
  { meeting_id: old.id, title: old.title, body_name: null, summary: "", agenda_url: old.agenda_url },
]);
assert.equal(previews.length, 1);
assert.equal(previews[0].title, clean.title);
assert.equal(previews[0].body_name, board);
assert.equal(previews[0].summary, clean.meeting_summary);
const rows = calendarMeetings([district, old]);
assert.equal(rows.length, 1);
assert(rows[0].meeting_alias_ids?.includes(old.id));
assert.match(rows[0].minutes_url!, /1s9TWeDqb/);
assert.deepEqual(calendarMeetings(rows), rows);
assert.deepEqual(calendarMeetings([old]), [old]);
const future = calendarMeetings([district, { ...old, agenda_url: "https://example.gov/2027.pdf" }]);
assert.equal(future.length, 2);
assert(!future[0].meeting_alias_ids?.includes(old.id));

const source = "9. Discussion and Possible Action to Approve a Monetary Incentive Andrew Feuling for Early Notification from Administrative, Certified and Classified Dan Carstens Staff of their Intent to Resign/Retire from the Carson City School District at the conclusion of the 2026-2027 school year, which may have a Fiscal Impact Not to Exceed $60,000 within the current budget cycle – for possible action.";
const item = { id: "topic", meeting_id: district.id, item_number: "9", item_type: "action", policy_area: "Schools",
  title: source.slice(0, 180) + "...", source_document_type: "agenda", source_url: district.packet_url,
  source_text: source, confidence_score: 0.72, parser_status: "source_excerpt", source_method: "automated_archive" } as PublicMeetingItemRecord;
const brief = describeMeetingItem(item, "agenda")!;
assert.equal(brief.category, "School staffing");
assert.equal(brief.label, "Proposal");
assert.match(brief.headline, /early notice/i);
assert.match(brief.summary, /resign or retire/);
assert.match(brief.summary, /\$60,000 in total/);
assert.doesNotMatch(brief.summary, /Feuling|Carstens|approved|…/);
assert.equal(describeMeetingItem(item, "board_packet")?.summary, brief.summary);
assert(!describeMeetingItem(item, "minutes")?.simplified);
assert(!describeMeetingItem({ ...item, source_text: source.replace("60,000", "65,000") }, "agenda")?.simplified);
assert.equal(meetingHighlights([{ ...item, parser_status: "needs_review" }]).length, 0);
assert.equal(describeMeetingItem({ ...item, item_type: "public_comment" }, "agenda"), null);
const second = { ...item, id: "copy", source_url: "https://city.gov/agenda.pdf" };
const grouped = groupMeetingExcerpts([item, second, { ...second, id: "decision", source_document_type: "minutes" }]);
assert.deepEqual(grouped.topics.map(t => t.id), ["topic", "decision"]);
assert.deepEqual(grouped.copies.get("topic"), [second]);
assert.equal(groupMeetingExcerpts([item, { ...second, meeting_id: "other" }]).topics.length, 2);
assert.equal(groupMeetingExcerpts([item, { ...second, parser_status: "parsed" }]).topics.length, 2);
assert.equal(groupMeetingExcerpts([item, { ...second, source_text: source + " Changed." }]).topics.length, 2);
assert.notEqual(wordingKey(source, "9", "agenda"), wordingKey(source, "9", "minutes"));
const wording = { category: brief.category, headline: brief.headline, explanation: brief.summary };
assert.deepEqual(validateWording(wording, source), wording);
for (const explanation of ["The measure passed.", "A $72,000 cap", "Cost per staff member $60", "A bonus…", "A".repeat(191)]) {
  assert.throws(() => validateWording({ ...wording, explanation }, source));
}
const minutes = "11. Discussion for possible action regarding the development of a policy addressing the use of artificial intelligence (AI) in public art and gallery submissions - All Wards";
const art = describeMeetingItem({ ...item, item_number: "11", source_text: minutes, title: minutes }, "minutes")!;
assert(art.simplified && art.label === "Minutes" && art.category === "Arts & technology");
console.log("Calendar labels, source-specific aliases, AI wording, changed evidence and duplicate sources passed.");
