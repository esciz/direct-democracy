import assert from "node:assert/strict";
import { nativeAgendaRange } from "@/lib/public-meetings/agenda-section";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isSpecificMeetingDocumentUrl, parseCachedPublicMeetingDocument } from "@/lib/public-meetings/importer";
import { isMeetingMinutesSource, meetingTextConflict } from "@/lib/public-meetings/meeting-text-evidence";
import { getPublicMeetingItems } from "@/lib/public-meetings/public-record-eligibility";
import type { PublicMeetingItemRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";

const meeting: PublicMeetingRecord = {
  id: "city-session", public_body_id: "board", meeting_date: "2026-08-21T01:00:00Z",
  title: "Board meeting", agenda_url: "https://example.gov/agenda.pdf",
  packet_url: "https://example.gov/packet.pdf", source_urls: [], meeting_type: "regular",
  minutes_url: null, video_url: null, transcript_url: null, meeting_summary: null,
  key_actions: [], vote_results: [], source_document_count: 2, ingestion_status: "parsed",
  document_hashes: [], created_at: "2026-08-10T00:00:00Z", updated_at: "2026-08-10T00:00:00Z",
};

// Representative Granicus HTML and Poppler line breaks, including a blank
// cover page, a standalone number, a departmental heading and embedded minutes.
const notice = "Day:\nDate:\nTime:\nThursday\nAugust 20, 2026\n";
const agenda = notice + "\f\f1. Call to Order\n2. Roll Call\n3. Purchasing and Contracts\n3.a\n" +
  "For Possible Action: Discussion and possible action regarding a proposed contract with " +
  "Example Company for the court system, for up to $2,259,689 over 5 years.\nClick Here for Staff Report\n" +
  "\f3.B For Possible Action: Discussion and possible action regarding authorization to purchase\n" +
  "portable fencing for Centennial Park for a total not to exceed amount of $148,919.80.\n" +
  "4.\nFinance\n4.a For Discussion Only: Review an update to the school &amp; community budget plan.\n" +
  "5. For Possible Action: To Adjourn\n";
const packet = agenda + "\fMinutes of the July 16, 2026 Meeting\n1. Approve the previous budget of $8,500.\n2. Review old fees.\n";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const input = { meeting, body: null, documentId: "packet", documentType: "board_packet" as const, text: packet,
  sourceUrl: meeting.packet_url, sourceHash: sha("packet"), textPath: "file.txt", sourcePath: "file.pdf", ocr: false, pdfPageCount: 5 };
const visible = (changes: Partial<Parameters<typeof parseCachedPublicMeetingDocument>[0]> = {}) =>
  getPublicMeetingItems(parseCachedPublicMeetingDocument({ ...input, ...changes }));
const topics = visible();
assert.deepEqual(topics.map(item => item.item_number), ["1", "2", "3.a", "3.b", "4.a"]);
assert.deepEqual(topics.map(item => item.source_page), [3, 3, 3, 4, 4]);
assert.match(topics[2].source_text, /2,259,689/);
assert.doesNotMatch(topics[2].source_text, /fencing|148,919/);
assert.match(topics[3].source_text, /148,919\.80/);
assert.doesNotMatch(topics[3].source_text, /2,259,689|Finance/);
assert.match(topics[4].title, /school & community/);
assert.match(topics[4].source_text, /school &amp; community/);
assert.ok(topics.every(item => !item.source_text.includes("8,500") && item.vote_outcome === null));
assert.notEqual(topics[3].one_sentence_summary, topics[3].title);
assert.ok(visible({ pdfPageCount: 8 }).every(item => item.source_page === null));
assert.ok(visible({ pdfPageCount: undefined }).every(item => item.source_page === null));
assert.equal(visible({ text: packet.replace("5. For Possible Action: To Adjourn", "5. Other business") }).length, 0);
assert.equal(visible({ text: packet.replace("4.\nFinance", "6.\nFinance") }).length, 0);
assert.equal(visible({ text: packet.replace("August 20", "August 19") }).length, 0);
assert.equal(visible({ ocr: true }).length, 0);
assert.equal(visible({ text: packet.replace("3.B", "3.a") }).filter(item => item.item_number === "3.a").length, 0);
assert.equal(visible({ text: packet.replace("3.B", "3.c") }).filter(item => item.item_number === "3.c").length, 0);
assert.equal(visible({ text: packet.replace("3.B", "8.b") }).filter(item => item.item_number === "8.b").length, 0);
assert.equal(meetingTextConflict("Late Material\nPublic Comment\nFrom: Clerk\nTo: Public\nSubject: petition", meeting.meeting_date, "minutes"), "correspondence_not_meeting_text");
assert.equal(meetingTextConflict("Minutes of the July 16, 2026 Meeting", meeting.meeting_date, "minutes"), "notice_date_conflicts_with_meeting");
assert.equal(meetingTextConflict("Meeting Minutes\n1. Approval of minutes of the July 16, 2026 meeting", meeting.meeting_date, "minutes"), null);
assert.equal(meetingTextConflict("Date: August 14, 2026 Time Posted: 2 pm", meeting.meeting_date, "agenda"), null);
assert.equal(meetingTextConflict('[{"meetingTypeId":42,"documentList":[]}]', meeting.meeting_date, "agenda"), "calendar_metadata_not_meeting_text");

assert.ok(isSpecificMeetingDocumentUrl("https://washoe-nv.legistar.com/View.ashx?M=AADA&ID=123"));
assert.ok(!isSpecificMeetingDocumentUrl("https://washoe-nv.legistar.com/View.ashx?M=AADA&ID=123&ID=222"));
assert.ok(!isSpecificMeetingDocumentUrl("https://example.net/View.ashx?M=AADA&ID=123"));

// Exercise immutable sidecars and the actual reprocessing command in an isolated ledger.
const project = process.cwd();
const scratch = mkdtempSync(path.join(tmpdir(), "meeting-evidence-"));
const dir = path.join(scratch, "data/generated");
const save = (name: string, value: unknown) => writeFileSync(path.join(dir, name), JSON.stringify(value));
const load = (name: string) => JSON.parse(readFileSync(path.join(dir, name), "utf8"));
const run = (args: string[] = []) => {
  execFileSync(process.execPath, ["--import", "tsx", path.join(project, "scripts/reprocess-cached-meeting-items.ts"), ...args],
    { cwd: scratch, stdio: "pipe", env: { ...process.env, TSX_TSCONFIG_PATH: path.join(project, "tsconfig.json") } });
  return getPublicMeetingItems(load("public-meeting-items.json") as PublicMeetingItemRecord[]);
};
try {
  mkdirSync(dir, { recursive: true });
  symlinkSync(path.join(project, "node_modules"), path.join(scratch, "node_modules"));
  save("public-meetings.json", [meeting]);
  const texts = [
    { documentId: "agenda", documentType: "agenda", sourceUrl: meeting.agenda_url, text: agenda, pdfPageCount: 4 },
    { documentId: "packet", documentType: "packet", sourceUrl: meeting.packet_url, text: packet.replace("the court system", "the court system project"), pdfPageCount: 5 },
  ].map(({ text, ...row }) => {
    writeFileSync(path.join(dir, row.documentId + ".txt"), text);
    return { ...row, meetingId: meeting.id, extractedTextPath: "data/generated/" + row.documentId + ".txt",
      extractedTextSha256: sha(text), sourceContentHash: sha(row.documentId), extractionQuality: "high", extractionMethod: "native_text" };
  });
  save("public-meeting-document-text.json", { records: texts });
  save("public-meeting-document-cache-index.json", { records: texts.map(row => ({ documentId: row.documentId, contentHash: row.sourceContentHash })) });
  const sources = texts.map(row => ({ id: row.documentId, meetingId: meeting.id, documentType: row.documentType, sourceUrl: row.sourceUrl }));
  save("public-meeting-source-documents.json", { records: sources });
  const first = run();
  assert.equal(first.filter(item => item.item_number === "3.a").length, 1, "Packet copy must not duplicate the agenda");
  assert.equal(first.find(item => item.item_number === "3.a")?.source_url, meeting.agenda_url);
  assert.equal(first.find(item => item.item_number === "3.b")?.source_page, 4);
  assert.deepEqual(run(["--force"]), first);
  const onlyAgenda = ["--document-type=agenda"];
  writeFileSync(path.join(dir, "agenda.txt"), agenda.replace("148,919", "148,100"));
  assert.ok(run(onlyAgenda).every(item => item.source_url !== meeting.agenda_url), "Same-length tampering invalidates published excerpts");
  assert.equal(load("public-meeting-item-processing-report.json").records[0].reason, "extracted_text_integrity_failed");
  writeFileSync(path.join(dir, "agenda.txt"), agenda);
  assert.ok(run(onlyAgenda).some(item => item.item_number === "3.b"));
  save("public-meeting-source-documents.json", { records: [sources[1]] });
  assert.ok(run(onlyAgenda).every(item => item.source_url !== meeting.agenda_url), "Lost citation invalidates eligibility on unchanged text");
  save("public-meeting-source-documents.json", { records: sources });
  assert.ok(run(onlyAgenda).some(item => item.item_number === "3.b"), "Restored citation revisits unchanged text");
  const minutesUrl = "https://example.gov/minutes.pdf";
  const reviewText = "School transportation funding review";
  const legacy = { ...first[0], id: "legacy", item_number: "2", source_document_type: undefined, item_type: "action",
    parser_status: "parsed", source_method: "manual_cache", title: reviewText, source_text: reviewText, description: null };
  const proposed = [
    { source_url: meeting.agenda_url },
    { source_url: meeting.packet_url },
    { source_url: minutesUrl, source_document_type: "agenda" },
    { source_url: "https://washoe-nv.legistar.com/View.ashx?M=A&ID=1134961" },
    { source_url: "https://washoe-nv.legistar.com/View.ashx?M=AADA&ID=1134961" },
    { source_url: "https://example.gov/other.pdf" },
  ].map((source, index) => ({
    ...legacy, ...source, id: "proposal-" + index, title: "Review approved project", vote_outcome: "Approved unanimously",
    source_text: "If approved, authorize the previously approved project. Motion carried unanimously 3-0.",
  }));
  assert.ok(proposed.every(item => !isMeetingMinutesSource(item, meeting)));
  assert.ok(isMeetingMinutesSource({ source_url: "https://washoe-nv.legistar.com/View.ashx?M=M&ID=1134961" }));
  const misleadingMinutes = [
    "The permit, if approved, will take effect in July.",
    "The contract was previously approved unanimously.",
    "Motion carried. The next motion failed.",
  ].map((source_text, index) => ({
    ...legacy, id: "ambiguous-" + index, source_url: minutesUrl, source_document_type: "minutes",
    title: "Permit application", source_text, vote_outcome: "Approved unanimously",
  }));
  save("public-meeting-items.json", [legacy, ...proposed, ...misleadingMinutes]);
  save("public-meeting-source-documents.json", { records: [{ id: "minutes", meetingId: meeting.id, documentType: "minutes", sourceUrl: minutesUrl }] });
  save("public-meeting-document-cache-index.json", { records: [{ documentId: "minutes", contentHash: sha("minutes") }] });
  const actions = (passage: string, digest?: string) => {
    const text = passage + "\n" + "Supporting committee background and discussion. ".repeat(35);
    writeFileSync(path.join(dir, "minutes.txt"), text);
    save("public-meeting-document-text.json", { records: [{ documentId: "minutes", documentType: "minutes", meetingId: meeting.id,
      extractionMethod: "native_text", extractionQuality: "high", textLength: text.length, sourceContentHash: sha("minutes"),
      extractedTextPath: "data/generated/minutes.txt", extractedTextSha256: digest ?? sha(text), sourceUrl: minutesUrl }] });
    execFileSync(process.execPath, ["--import", "tsx", path.join(project, "scripts/generate-public-meeting-action-results.ts")],
      { cwd: scratch, stdio: "pipe", env: { ...process.env, TSX_TSCONFIG_PATH: path.join(project, "tsconfig.json") } });
    return load("public-meeting-action-results.json").records;
  };
  const motion = "Motion by Jane Smith. Seconded by John Jones. Motion carried unanimously 2-0.";
  const passage = "2. " + reviewText + "\n" + motion;
  assert.equal(actions("1. Other business. " + motion + "\n2. " + reviewText + "\n3. Other business. " + motion).length, 0);
  assert.equal(actions("2. Unrelated hearing. " + motion).length, 0);
  assert.equal(actions("Minutes of the August 19, 2026 Meeting\n" + passage).length, 0);
  assert.equal(actions("Late Material\nPublic Comment\nFrom: Clerk\nTo: Public\nSubject: Petition\n" + passage).length, 0);
  assert.equal(actions(passage, sha("tampered")).length, 0);
  const contextResults = actions(passage);
  assert.equal(contextResults.length, 1);
  assert.ok(contextResults[0].needsReview, "A cross-document motion is only a review candidate");
  assert.equal(contextResults[0].sourceUrl, minutesUrl);
  save("public-meeting-items.json", [{ ...legacy, source_url: minutesUrl, source_text: motion,
    vote_outcome: "Motion carried unanimously 2-0", parser_status: "partially_parsed" }]);
  const partial = actions("Unrelated committee business.");
  assert.equal(partial.length, 1);
  assert.equal(partial[0].reviewReason, "minutes_item_not_fully_parsed");
  assert.equal(partial[0].needsReview, true);
  console.log("Agenda families, bounded packets, physical pages, date conflicts, duplicate suppression, tamper detection, citation recovery and minutes isolation passed.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

// One numbered Carson agenda can cover two boards and a return to the first.
const jointHeader = "CARSON CITY CONSOLIDATED MUNICIPALITY\nNOTICE OF THE MEETING OF THE\nBOARD OF SUPERVISORS AND BOARD OF HEALTH\nDate: March 5, 2026";
const beforeBreak = jointHeader + "\n1. Call to Order\n2. Public Comment\n3. For Possible Action: To Adjourn";
const afterBreak = "\nBoard of Health\n4.\nCall to Order - Board of Health\n5.\nHealth\n5.a\nFor Possible Action: Approve grant funding\n6. To Adjourn as the Board of Health";
const joined = beforeBreak + afterBreak;
assert.equal(nativeAgendaRange(joined + "\n7. Staff Report")?.text.endsWith("Board of Health"), true);
assert.match(nativeAgendaRange(joined.replace("4.\nCall", "Board of Supervisors and Board of March 5, 2026\nHealth\n\f\n4. Call"))!.text, /5\.a/);
assert.doesNotMatch(nativeAgendaRange(joined.replace("4.\nCall", "Background documents\n4. Call"))!.text, /5\.a/);
assert.doesNotMatch(nativeAgendaRange(joined.replace("4.\nCall", "7. Call"))!.text, /5\.a/);
assert.doesNotMatch(nativeAgendaRange(joined.replace("Call to Order - Board of Health", "Call to Order - Planning Commission"))!.text, /5\.a/);
const back = beforeBreak.replace("BOARD OF HEALTH", "REDEVELOPMENT AUTHORITY") +
  " as the Redevelopment Authority\n4.\nReconvene as the Board of Supervisors\n5. Finance\n5.a\nFor Possible Action: Adopt the resolution\n6. Adjourn";
assert.match(nativeAgendaRange(back)!.text, /Adopt the resolution/);
assert(!nativeAgendaRange(back.replace("6. Adjourn", "6. Other business")));
