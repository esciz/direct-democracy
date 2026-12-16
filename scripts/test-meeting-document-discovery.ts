import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { linkedMeetingDocuments, VIEWER_LINK_LIMIT } from "@/lib/public-meetings/document-links";
import { attachDiligentDocuments, parseLegistarCalendar, type PriorityMeeting } from "@/lib/public-meetings/nevada-priority-sources";
import type { PublicMeetingSourceSeed } from "@/lib/public-meetings/types";
import type { discoverDocuments } from "./discover-public-meeting-source-documents";

const day = "2026-09-03";
const carson = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=2924";
const report = (n: number) => "https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/" + n.toString(16).padStart(33, "0") + ".pdf";
const legistar = "https://washoe-nv.legistar.com/";
const legistarLinks = `<a href="View.ashx?ID=99&amp;M=AADA">Accessible Agenda</a>
  <a href="/View.ashx?M=A&amp;ID=99">Agenda</a>
  <a href="View.ashx?M=M&amp;ID=99">Minutes</a>
  <a href="View.ashx?M=M&amp;ID=98">Minutes</a>
  <a href="https://other.legistar.com/View.ashx?M=M&amp;ID=99">Minutes</a>`;
const fromPage = (url: string, html: string) => linkedMeetingDocuments(url, day, html).records;
assert.deepEqual(fromPage(legistar + "MeetingDetail.aspx?ID=99", legistarLinks).map(x => x.sourceUrl),
  [legistar + "View.ashx?M=A&ID=99", legistar + "View.ashx?M=M&ID=99"]);
const [calendar] = parseLegistarCalendar(`<tr><td>Health Board</td><td>9/3/2026</td>
  <td><a href="View.ashx?ID=99&amp;M=IC">Calendar</a></td><td>1:00 PM</td><td>City Hall</td>
  <td>${legistarLinks}</td></tr>`, { id: "washoe-county-commission" } as PublicMeetingSourceSeed, legistar + "Calendar.aspx");
assert.equal(calendar.packetUrl, null, "Accessible agendas must not count as a packet");
assert.equal(calendar.agendaUrl, legistar + "View.ashx?M=A&ID=99");
assert.ok(calendar.sourceUrls.includes(legistar + "View.ashx?ID=99&M=AADA"));

const school = "https://ccsd.community.diligentoneplatform.com";
const board = { sourceUrls: [] } as unknown as PriorityMeeting;
const pdf = { Id: 4, MeetingId: 10, DocumentType: 4, Format: "pdf", Type: 1, Name: "Board meeting" };
attachDiligentDocuments(board, { Documents: [pdf, { ...pdf, Id: 5, Format: "docx", DocumentType: 1 },
  { ...pdf, Id: 6, MeetingId: 11 }, { ...pdf, Id: 7, PublicReleaseDelayDateString: "2999-01-01" },
  { ...pdf, Id: 8, DocumentType: 8 }, { ...pdf, Id: 9, PublicReleaseDelayDateString: "unconfirmed" }] }, 10, school);
assert.equal(board.agendaUrl, school + "/document/5");
assert.deepEqual(board.sourceUrls, [school + "/document/4/Board%20meeting%20-%20Agenda.pdf"]);
const schoolLink = (text: string) => `<h4><a href="/document/12345678-aaaa-bbbb-cccc-123456789012"><span>${text}.pdf</span></a></h4>`;
assert.equal(fromPage(board.agendaUrl!, schoolLink("09.03.26 Ref. 2.03"))[0].itemNumber, "2.03");
assert.deepEqual(fromPage(board.agendaUrl!, schoolLink("08.03.26 Ref. 2.03") + schoolLink("Public Comment Ref. 2.03")), []);

const committee = "https://www.leg.state.nv.us/App/InterimCommittee/REL/Interim2025/Meeting/34894";
const frame = (file: string) => `<iframe src="/App/InterimCommittee/REL/Interim2025/PDF/Viewer?file=${encodeURIComponent(file)}&amp;isAgendaDocument=True&amp;isMinutesDocument=False"></iframe>`;
const embedded = "/App/InterimCommittee/REL/Document/33786/A04LOE073126.pdf";
assert.deepEqual(fromPage(committee, frame(embedded) + frame("//outside.example/agenda.pdf") + frame("/unrelated.pdf")).map(x => x.sourceUrl), ["https://www.leg.state.nv.us" + embedded]);
const caliente = "https://www.cityofcaliente.com/september-3-2026-city-council-agenda/";
const block = (d: number) => `<object data-wp-bind--hidden="ignored" data="/wp-content/uploads/2026/08/September-${d}-2026-Agenda-Signed.pdf"></object>`;
assert.equal(fromPage(caliente, block(2) + block(3)).length, 1);

const anchor = (url: string) => `<a href="${url}">Click Here for Staff Report</a>`;
const html = `<html><body>
<h3><span>6.a</span> <span>Street maintenance</span></h3>${anchor(report(1))}${anchor(report(1) + "#page=2")}
<h3>7. Multiple items</h3>${anchor(report(2))}
${anchor("https://attacker.example/report.pdf")}${anchor(report(3).replace("https://", "https://secret@"))}
${anchor(report(4).replace("carsoncity/", "anothercity/"))}
${anchor("javascript:alert(1)")}<script>${anchor(report(5))}</script><!-- ${anchor(report(6))} -->
<a href="${report(7)}">Draft minutes.pdf</a></body></html>`;
assert.deepEqual(fromPage(carson, html).map(x => x.sourceUrl), [report(1), report(2)]);
assert.deepEqual(fromPage(carson.replace(".com/", ".com.other.example/"), html), []);
const officeLink = report(8).replace(".pdf", ".docx");
assert.deepEqual(fromPage(carson, anchor(officeLink)), []);
assert.equal(linkedMeetingDocuments(carson, day, "<h3>8.a</h3>" + anchor(officeLink), { includeWordLinks: true }).records[0].itemNumber, "8.a");
const overLimit = linkedMeetingDocuments(carson, day, Array.from({ length: VIEWER_LINK_LIMIT + 2 }, (_, i) => anchor(report(i))).join(""));
assert.equal(overLimit.records.length, VIEWER_LINK_LIMIT);
assert.equal(overLimit.truncated, 2);

const root = process.cwd();
const fixture = mkdtempSync(path.join(os.tmpdir(), "dd-document-discovery-"));
const generated = path.join(fixture, "data/generated");
const write = (name: string, data: unknown) => writeFileSync(path.join(generated, name), JSON.stringify(data));
const artifact = "public-meeting-source-documents.json";
const scan = (): ReturnType<typeof discoverDocuments> => {
  execFileSync(process.execPath, ["--import", createRequire(import.meta.url).resolve("tsx"), path.join(root, "scripts/discover-public-meeting-source-documents.ts")],
    { cwd: fixture, env: { ...process.env, TSX_TSCONFIG_PATH: path.join(root, "tsconfig.json") }, stdio: "pipe" });
  return JSON.parse(readFileSync(path.join(generated, artifact), "utf8"));
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const id = (url: string) => "meeting-source-document-" + hash(url);
try {
  mkdirSync(path.join(generated, "public-meeting-document-cache"), { recursive: true });
  const meeting = { id: "supervisors", public_body_id: "body", meeting_date: day, agenda_url: carson,
    source_urls: [carson + "#page=2", "https://www.youtube.com/watch?v=abc", "https://example.new.swagit.com/videos/123",
      "https://reno.primegov.com/api/v2/PublicPortal/ListUpcomingMeetings?_=222", legistar + "View.ashx?M=IC&ID=99",
      "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2", "https://example.gov/notice.ics"] };
  const stableLocalPath = "data/generated/public-meeting-document-cache/meeting.html";
  const extractedTextPath = "data/generated/public-meeting-document-text-cache/agenda.txt";
  const entry = { sourceUrl: carson, documentId: id(carson), meetingId: meeting.id, contentType: "text/html", contentHash: hash(html), stableLocalPath };
  write("public-meetings.json", [meeting]);
  write("public-meeting-bodies.json", [{ id: "body", seed_source_id: "carson-city-board-of-supervisors" }]);
  write("public-meeting-items.json", ["6.A", "7", "7"].map((item_number, i) => ({
    id: "item-" + i, meeting_id: meeting.id, item_number, source_url: carson, source_local_path: stableLocalPath, cached_text_path: extractedTextPath,
  })));
  writeFileSync(path.join(fixture, stableLocalPath), html);
  write("public-meeting-document-cache-index.json", { records: [entry] });
  write("public-meeting-document-text.json", { records: [{ documentId: entry.documentId, meetingId: meeting.id, sourceContentHash: entry.contentHash, extractedTextPath }] });
  write("public-meeting-document-refresh-state.json", { records: [{ documentId: id(report(2)) }] });
  const first = scan();
  assert.equal(first.records.length, 3, "Sidecars, video, navigation, calendar and bulletin feeds must stay out of the queue");
  assert.equal(first.audit.totals.duplicateCachePathsExcluded, 2);
  assert.deepEqual(first.newLinkedDocumentIds, [id(report(1))], "Previously attempted downloads must honor their own backoff");
  const staff = first.records.find(x => x.sourceUrl === report(1))!;
  assert.equal(staff.documentType, "staff_report");
  assert.equal(staff.contentHash, null, "A URL digest is not evidence of downloaded bytes");
  assert.equal(staff.cached, false);
  assert.equal(staff.provenance[0].parentDocumentId, id(carson));
  assert.equal(staff.provenance[0].parentContentHash, hash(html));
  assert.deepEqual(staff.meetingItemIds, ["item-0"]);
  assert.deepEqual(first.records.find(x => x.sourceUrl === report(2))?.meetingItemIds, [], "Ambiguous item numbers are never guessed");
  const again = scan();
  assert.deepEqual(again.newLinkedDocumentIds, []);
  assert.deepEqual(again.records.map(x => x.id), first.records.map(x => x.id));
  write("public-meeting-cache-quarantine.json", { records: [entry] });
  assert.equal(scan().audit.totals.linkedDocuments, 0, "A quarantined viewer is never used as evidence");
  write("public-meeting-cache-quarantine.json", { records: [{ ...entry, contentHash: hash("older invalid bytes") }] });
  assert.equal(scan().audit.totals.linkedDocuments, 2, "A repaired version can recover independently");
  writeFileSync(path.join(fixture, stableLocalPath), html + "different");
  assert.equal(scan().audit.totals.linkedDocuments, 0, "Changed viewer bytes cannot inherit an old verification");
  writeFileSync(path.join(fixture, stableLocalPath), html);
  write("public-meetings.json", [meeting, { ...meeting, id: "other" }]);
  assert.equal(scan().audit.totals.linkedDocuments, 0, "An ambiguous viewer must not pass its attachments to either meeting");
  writeFileSync(path.join(generated, "public-meetings.json"), "{");
  const before = readFileSync(path.join(generated, artifact), "utf8");
  assert.throws(scan);
  assert.equal(readFileSync(path.join(generated, artifact), "utf8"), before, "Malformed input must not wipe the discovery ledger");
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
console.log("Meeting viewer discovery, provider identity, PDF alternatives, bounded staff report links, provenance, retry history and cache deduplication passed.");
