import assert from "node:assert/strict";
import { nativeAgendaRange } from "@/lib/public-meetings/agenda-section";
import { meetingTextConflict } from "@/lib/public-meetings/meeting-text-evidence";
import { recoverCarsonSchoolDocuments } from "@/lib/public-meetings/carson-school-folders";
import type { PublicMeetingRecord } from "@/lib/public-meetings/types";

const now = new Date("2026-12-14T01:00:00Z");
const board = "https://www.carsoncityschools.com/our-district/school-board";
const packets = "https://drive.google.com/drive/folders/yearPackets";
const minutes = "https://drive.google.com/drive/folders/yearMinutes";
const url = (id: string) => "https://drive.google.com/uc?export=download&id=" + id;
function meeting(day: string, linked = false): PublicMeetingRecord {
  const source_urls = linked ? [board, packets, minutes, url("p" + day), url("m" + day)] : [board];
  return {
    id: "meeting-carson-city-school-district-" + day + "-stable",
    public_body_id: "body-carson-city-school-district-carson-city-school-district-board-of-trustees",
    meeting_date: day + "T18:00:00-07:00", meeting_status: "scheduled", meeting_time_known: true,
    meeting_type: "School board meeting", title: "Carson City School District Board of Trustees — " + day,
    agenda_url: null, packet_url: linked ? url("p" + day) : null, minutes_url: linked ? url("m" + day) : null,
    video_url: null, transcript_url: null, meeting_summary: null, meeting_alias_ids: ["alias-" + day],
    key_actions: [], vote_results: [], source_urls, source_document_count: source_urls.length, document_hashes: [],
    ingestion_status: "parsed", created_at: day, updated_at: day,
  };
}
const row = (id: string, name: string) => `<tr data-selectable data-id="${id}"><td><strong>${name}.pdf</strong></td></tr>`;
const a = "2026-08-11", b = "2026-08-25", c = "2026-09-08";
const packet = (day: string) => row("p" + day, day + " Agenda &amp; Supporting Material");
const record = (day: string) => row("m" + day, day + "-Approved Meeting Minutes");
const agendaFiles = packet(a) + packet(b) + packet(c) + row("slides", c + " Additional Material");
const minuteFiles = record(a) + record(b) + record(c);
const original = [meeting(a, true), meeting(b, true), { ...meeting(c), meeting_date: "2026-09-09T01:00:00.000Z" }];
const recover = (records: PublicMeetingRecord[], agendas = agendaFiles, approvals = minuteFiles, when = now) =>
  recoverCarsonSchoolDocuments(records, async folder => {
    assert([packets, minutes].includes(folder));
    return folder === packets ? agendas : approvals;
  }, when);

async function main() {
  const workshop = `CARSON CITY SCHOOL DISTRICT
Tuesday, November 10, 2026
SCHOOL BOARD MEETING
CALL BOARD WORKSHOP TO ORDER – 3:00 P.M.
1. Round table discussion among Board Members and Staff addressing the following topic: – for
discussion only; no action.
• Workshop topic
CALL BOARD MEETING TO ORDER – 6:00 P.M.
2. Adoption of the Agenda
3. Public comment
4. Adjournment
1. Attachment`;
  const start = "2026-11-11T02:00:00Z";
  assert(nativeAgendaRange(workshop)?.text.endsWith("4. Adjournment"));
  for (const part of ["CARSON CITY SCHOOL DISTRICT", "CALL BOARD WORKSHOP", "no action.", "CALL BOARD MEETING", "Adoption of the Agenda", "4. Adjournment"]) {
    assert.equal(nativeAgendaRange(workshop.replace(part, "")), null, part);
  }
  assert.equal(meetingTextConflict(workshop, start, "packet"), null);
  assert.equal(meetingTextConflict(workshop, "2026-11-11", "packet"), "notice_date_conflicts_with_meeting");
  const heading = "MINUTES OF THE MEETING OF THE\nCARSON CITY SCHOOL DISTRICT\nBOARD OF TRUSTEES\nTuesday, November 10, 2026 3:00 p.m.";
  assert.equal(meetingTextConflict(heading, start, "minutes"), null);
  assert.equal(meetingTextConflict(heading, "2026-11-11", "minutes"), "notice_date_conflicts_with_meeting");
  const before = structuredClone(original);
  const result = await recover(original, agendaFiles + packet("2026-10-01"), minuteFiles + record("2026-10-01"));
  assert.deepEqual(original, before);
  assert.deepEqual([result.added, result.updated, result.warnings, result.meetings.length], [3, 1, [], 3]);
  const m = result.meetings[2];
  assert.equal(m.meeting_date, original[2].meeting_date);
  assert.equal(m.id, original[2].id);
  assert.deepEqual(m.meeting_alias_ids, original[2].meeting_alias_ids);
  assert.equal(m.agenda_url, null);
  assert.equal(m.packet_url, url("p" + c));
  assert.equal(m.minutes_url, url("m" + c));
  assert(m.source_urls.includes(url("slides")));
  const retry = await recover(result.meetings);
  assert.deepEqual(retry.meetings, result.meetings);
  assert.equal(retry.added, 0);
  assert.equal((await recover(original, undefined, undefined, new Date("2027-01-07"))).added, 3);
  assert.equal((await recover(original, undefined, undefined, new Date("2026-09-08T01:00Z"))).added, 0);
  for (const target of [{ ...original[2], meeting_status: "cancelled" as const },
    { ...original[2], meeting_status: "rescheduled" as const }, { ...original[2], source_urls: [] },
    { ...original[2], public_body_id: "other" }, { ...original[2], meeting_date: "2026-09-10" }]) {
    assert.equal((await recover([...original.slice(0, 2), target])).added, 0);
  }
  assert.equal((await recover([...original, { ...original[2], id: "other-session" }])).added, 0);
  assert.equal((await recover(original.slice(1))).added, 0);
  assert.equal((await recover(original, packet(a) + packet(c), minuteFiles)).added, 0);
  assert.equal((await recover(original, agendaFiles.replace(packet(c), ""))).added, 0);
  assert.equal((await recover(original, agendaFiles + row("ambiguous", c + " Agenda &amp; Supporting Material"))).added, 0);
  const other = { ...meeting("2026-01-01"), public_body_id: "other", source_urls: ["https://drive.google.com/file/d/p" + c + "/view"] };
  assert.equal((await recover([...original, other])).added, 0);
  assert.equal((await recover(original, agendaFiles, record(a) + record(b) + row("draft", c + " Draft Meeting Minutes"))).meetings[2].minutes_url, null);
  assert.equal((await recover(original, agendaFiles, minuteFiles + row("other", c + " Approved Meeting Minutes"))).meetings[2].minutes_url, null);
  const blocked = await recoverCarsonSchoolDocuments(original, async u => {
    if (u === minutes) throw new Error("403");
    return agendaFiles;
  }, now);
  assert.equal(blocked.added, 2);
  assert.match(blocked.warnings.join(" "), /403/);
  const malicious = original.map(m => ({ ...m, source_urls: [...m.source_urls, packets + "?other", packets.replace(".com", ".com.example")] }));
  assert.deepEqual((await recover(malicious)).warnings, []);
  console.log("Carson school folder recovery, local dates, ownership, ambiguous files, partial failures and replay passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
