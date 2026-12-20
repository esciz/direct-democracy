import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CARSON_PUBLIC_CALENDAR, carsonSupervisorNotices, discoverCarsonPublicCalendar, parseCarsonPublicCalendar } from "../lib/public-meetings/carson-calendar";
import type { PublicMeetingRecord, PublicMeetingSourceSeed } from "../lib/public-meetings/types";
async function main() {
const seed = (JSON.parse(readFileSync("data/seed/public-meeting-sources.json", "utf8")) as PublicMeetingSourceSeed[]).find(row => row.id === "carson-city-board-of-supervisors")!;
const item = (id: number, title: string, time = "4:00 PM") => `<div class="calendar_item"><span class="calendar_eventtime">${time}</span><a class="calendar_eventlink" href="/Home/Components/Calendar/Event/${id}/14?curm=9&amp;cury=2026">${title}</a></div>`;
const page = (date: string, items: string, next = "") => `<table><td class="calendar_day calendar_day_with_items" aria-label="Scheduled events, ${date}">${items}</td></table>${next ? `<a class="next" href="${next}">Next Month &gt;</a>` : ""}`;
const september = page("Wednesday, September 30, 2026", item(13032, "Planning Commission") + item(99, "Community Flu Event") + item(98, "School Board Concert") + item(97, "Cultural Commission ***CANCELED***"));
const parsed = parseCarsonPublicCalendar(september, seed);
assert.equal(parsed.length, 2);
assert.equal(parsed[0].meetingDate, "2026-09-30T23:00:00.000Z");
assert.equal(parsed[0].sourceUrl, "https://www.carsoncity.gov/Home/Components/Calendar/Event/13032/14");
assert.equal(parsed[0].agendaUrl, null);
assert.equal(parsed[0].sourceDocumentCount, 0);
assert.equal(parsed[1].meetingStatus, "cancelled");
const winter = parseCarsonPublicCalendar(page("December 3, 2026", item(13032, "Planning Commission") + item(77, "Board of Supervisors", "")), seed);
assert.equal(winter[0].meetingDate, "2026-12-04T00:00:00.000Z");
assert.equal(winter[0].id, parsed[0].id, "Native calendar identity survives rescheduling");
assert.equal(winter[1].meetingDate, "2026-12-03");
assert.equal(winter[1].meetingTimeKnown, false, "Do not invent attendance time");
assert.throws(() => parseCarsonPublicCalendar("<html>Sign in</html>", seed), /markup unavailable/);
assert.equal(parseCarsonPublicCalendar(page("September 31, 2026", item(1, "Planning Commission")), seed).length, 0);
let calls = 0;
const records = await discoverCarsonPublicCalendar(seed, async () => {
  calls++;
  return page("September 30, 2026", item(calls, "Planning Commission"), `${CARSON_PUBLIC_CALENDAR}/-curm-${9 + calls}/-cury-2026`);
}, new Date("2026-09-20T20:00:00Z"));
assert.equal(calls, 3, "Pagination is bounded");
assert.equal(records.length, 3, "Distinct occurrence IDs stay separate");
let warnings = 0;
const partial = await discoverCarsonPublicCalendar(seed, async url => {
  if (url !== CARSON_PUBLIC_CALENDAR) throw new Error("provider unavailable");
  return page("September 30, 2026", item(13032, "Planning Commission"), `${CARSON_PUBLIC_CALENDAR}/-curm-10/-cury-2026`);
}, new Date("2026-09-20T20:00:00Z"), () => warnings++);
assert.equal(partial.length, 1);
assert.equal(warnings, 1);
assert.equal((await discoverCarsonPublicCalendar(seed, async () => september, new Date("2026-10-01T20:00:00Z"))).length, 0, "Do not duplicate historical archive entries");
await assert.rejects(discoverCarsonPublicCalendar(seed, async () => "access check"), /unavailable/);
const cancelled = parseCarsonPublicCalendar(page("January 12, 2027", item(811, "CANCELLED: Carson City Board of Supervisors Special Meeting")), seed)[0];
assert.equal(cancelled.publicBodyName, "Board of Supervisors");
assert.equal(cancelled.meetingStatus, "cancelled");
const localMidnight = new Date("2026-10-01T07:02:00.000Z");
assert.equal((await discoverCarsonPublicCalendar(seed, async () => page("September 30, 2026", item(810, "Board of Supervisors", "6:30 PM")), localMidnight)).length, 0);
const notice = `<div class="subtoday-notice-item "><span class="subtoday-notice-time-date">01/12/2027</span><span class="subtoday-notice-time-clock">10:30 AM</span><div class="subtoday-notice-body"><a href="https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&amp;event_id=99">Carson City Board of Supervisors</a></div><div class="subtoday-notice-posted">Date Posted: <strong>12/20/2026</strong></div></div>`;
const now = new Date("2026-12-20T20:00:00Z");
const posted = carsonSupervisorNotices(notice, seed, [], now);
assert.equal(posted.length, 1);
assert.equal(posted[0].meetingDate, "2027-01-12T18:30:00.000Z");
assert.ok(posted[0].sourceUrls.includes("https://notice.nv.gov/"));
assert.equal(carsonSupervisorNotices(notice, seed, [{ id: posted[0].id, meeting_date: posted[0].meetingDate, meeting_status: "cancelled", source_urls: [] } as unknown as PublicMeetingRecord], now).length, 0);
assert.equal(carsonSupervisorNotices(notice.replace("item ", "item is-cancelled"), seed, [], now)[0].meetingStatus, "cancelled");
for (const invalid of [notice.replace("Carson City Board", "Another Board"), notice.replace("10:30 AM", "TBD"),
  notice.replace("carsoncity.granicus.com", "example.org"), notice.replace("01/12/2027", "01/12/2026"),
  notice.replace("event_id", "clip_id"), notice + notice.replace("01/12/2027", "02/14/2027")]) {
  assert.equal(carsonSupervisorNotices(invalid, seed, [], now).length, 0);
}
console.log("Carson public calendar tests passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
