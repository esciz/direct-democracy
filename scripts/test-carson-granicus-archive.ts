import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCarsonGranicusArchive } from "../lib/public-meetings/importer";
import type { PublicMeetingSourceSeed } from "../lib/public-meetings/types";

const seed = (JSON.parse(readFileSync("data/seed/public-meeting-sources.json", "utf8")) as PublicMeetingSourceSeed[])
  .find(row => row.id === "carson-city-board-of-supervisors")!;
const row = (name: string, date: string, hidden = true) => `<tr class="listingRow">
  <td>${hidden ? '<span class="visuallyHidden">Name, </span>' : ""}${name}</td>
  <td>${hidden ? '<span class="extra visuallyHidden">Date, </span>' : ""}${date}</td>
  <td><a href="//carsoncity.granicus.com/AgendaViewer.php?view_id=2&amp;event_id=2546">Agenda</a></td>
  <td><a href="https://example.gov/packet.pdf">Agenda Packet</a></td></tr>`;
const winter = parseCarsonGranicusArchive(row("Board of Supervisors", "Dec&nbsp;17,&nbsp;2026 - 08:30&nbsp;AM"), seed)[0];
assert.equal(winter.publicBodyName, "Board of Supervisors");
assert.equal(winter.meetingDate, "2026-12-17T16:30:00.000Z", "December uses Pacific standard time");
assert.equal(winter.meetingTimeKnown, true);
assert.equal(winter.agendaUrl, "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&event_id=2546");
const old = parseCarsonGranicusArchive(row("Board of Supervisors", "Dec 17, 2026 - 08:30 AM", false), seed)[0];
assert.equal(winter.id, old.id, "Accessibility labels cannot change the meeting identity");
const summer = parseCarsonGranicusArchive(row("Planning Commission", "Jul 29, 2026 - 05:00 PM"), seed)[0];
assert.equal(summer.meetingDate, "2026-07-30T00:00:00.000Z", "July uses Pacific daylight time");
const dateOnly = parseCarsonGranicusArchive(row("Planning Commission", "Dec 15, 2026"), seed)[0];
assert.equal(dateOnly.meetingDate, "2026-12-15");
assert.equal(dateOnly.meetingTimeKnown, false, "Missing times must remain unknown");
assert.equal(parseCarsonGranicusArchive(row("Planning Commission", "Feb 30, 2026"), seed).length, 0);
assert.throws(() => parseCarsonGranicusArchive("<title>Access denied</title>", seed), /markup unavailable/);
const listing = row("Board of Supervisors", "Jan 12, 2027 - 08:30 AM").replace(' class="listingRow"', "");
const future = (content: string) => `<table aria-labelledby="upcoming-events-heading"><tbody>${content}</tbody></table>`;
assert.equal(parseCarsonGranicusArchive(future(listing), seed)[0].meetingDate, "2027-01-12T16:30:00.000Z");
assert.equal(parseCarsonGranicusArchive(future(listing.replace("Board of Supervisors", "CANCELLED: Board of Supervisors")), seed)[0].meetingStatus, "cancelled");
assert.throws(() => parseCarsonGranicusArchive(future(listing.replace("carsoncity.granicus.com", "another.granicus.com")), seed), /markup unavailable/);
assert.throws(() => parseCarsonGranicusArchive(listing, seed), /markup unavailable/);
console.log("Carson Granicus archive: accessible labels, stable identity, winter/summer time, unknown time and invalid responses passed.");

const joint = row("Board of Supervisors and Board of Health", "Sep 3, 2026 - 08:27 AM").replace("event_id=2546", "clip_id=2931");
const option = (id: number, name: string, clip = 2931) =>
  '<option value="//carsoncity.granicus.com/MinutesViewer.php?view_id=2&amp;clip_id=' + clip + '&amp;doc_id=45ad7615-c97d-11f1-89ef-005056a8479' + id + '">' + name + '</option>';
const dropdown = '<td><select name="multiDocSelect" id="documentSelector_2931">' +
  option(1, "BOS Official Minutes and Public Comment") + option(2, "BOH Minutes and Public Comment") +
  option(2, "BOH Minutes and Public Comment") + option(3, "Official Minutes", 2932) + option(4, "Motions and Votes") +
  option(5, "Public Comment") + option(6, "Official Minutes").replace("carsoncity.granicus.com", "example.org") +
  '</select></td>';
const withMinutes = parseCarsonGranicusArchive(joint.replace("</tr>", dropdown + "</tr>"), seed)[0];
const original = parseCarsonGranicusArchive(joint, seed)[0];
assert.equal(withMinutes.id, original.id, "Publishing supplemental minutes preserves the meeting ID");
assert.equal(withMinutes.minutesUrl, null, "No one board represents a whole joint meeting");
assert.equal(withMinutes.sourceDocumentCount, original.sourceDocumentCount + 2);
assert.deepEqual(withMinutes.sourceUrls.filter(url => url.includes("MinutesViewer")), [1, 2].map(i =>
  "https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=2931&doc_id=45ad7615-c97d-11f1-89ef-005056a8479" + i));
assert.deepEqual(parseCarsonGranicusArchive(joint.replace("</tr>", dropdown.replace("documentSelector_2931", "documentSelector_999") + "</tr>"), seed)[0].sourceUrls, original.sourceUrls);
console.log("Granicus minutes menu preserves separate same-clip sources and skips unrelated options.");
