import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { board, boardActions, boardMember, meetingRollCalls, parseBoardMotion } from "../lib/officials/carson-board";
import minutes from "../lib/officials/carson-roll-calls.json";
import { resolveFinanceOfficialId } from "../lib/officials/office-identity";

const replay = process.argv.includes("--archive");
function records(file: string): Record<string, string>[] {
  return JSON.parse(readFileSync("data/generated/" + file + ".json", "utf8")).records;
}
const documents = replay ? records("public-meeting-document-text") : [];
const cache = replay ? records("public-meeting-document-cache-index") : [];
const normalize = (line: string) => line.replaceAll("|", " ").replace(/\s+/g, " ").trim().replace(/;$/, "").trim();
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const event = {
  startsAt: minutes[0].date,
  meetingRecordId: "meeting-carson-city-board-of-supervisors-board-of-supervisors-" + minutes[0].date,
  minutesUrl: minutes[0].minutesUrl,
  agendaUrl: null,
};
let count = 0;
for (const [index, meeting] of minutes.entries()) {
  if (index) assert.ok(meeting.date < minutes[index - 1].date);
  assert.equal(meetingRollCalls({ ...event, startsAt: meeting.date, minutesUrl: meeting.minutesUrl }).length, meeting.calls.length);
  for (const call of meeting.calls) {
    assert.ok(parseBoardMotion(call), meeting.date + " " + call.item);
    assert.match(call.item, /^\d+\.[a-z]$/);
    assert.ok(call.title.trim());
    count++;
  }
  if (!replay) continue;
  const doc = documents.find(row => row.sourceUrl === meeting.minutesUrl && row.sourceContentHash === meeting.sha256);
  const pdf = cache.find(row => row.sourceUrl === meeting.minutesUrl && row.contentHash === meeting.sha256);
  assert.ok(doc && pdf, meeting.date);
  assert.equal(sha256(pdf.stableLocalPath), meeting.sha256);
  assert.equal(sha256(doc.extractedTextPath), doc.extractedTextSha256);
  const text = readFileSync(doc.extractedTextPath, "utf8");
  const date = new Date(meeting.date).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  assert.ok(text.startsWith("CARSON CITY BOARD OF SUPERVISORS\nMinutes of the " + date + " Meeting"), meeting.date);
  assert.equal(doc.pdfPageCount, meeting.pages);
  const blocks = [...text.matchAll(/^RESULT:\s*(.+)\nMOVER:\s*(.+)\nSECONDER:\s*(.+)\nAYES:\s*(.+)\nNAYS:\s*(.+)\nABSTENTIONS:\s*(.+)\nABSENT:\s*(.+)/gm)];
  for (const call of meeting.calls) {
    const block = blocks[call.ordinal - 1];
    assert.ok(block);
    assert.equal(text.slice(0, block.index).split("\f").length, call.page);
    assert.deepEqual(block.slice(1).map(normalize), [call.result, call.mover, call.seconder, call.ayes, call.nays, call.abstentions, call.absent]);
  }
}
const motion = minutes[0].calls[0];
assert.equal(parseBoardMotion({ ...motion, ayes: "All" }), null);
assert.equal(parseBoardMotion({ ...motion, nays: "Supervisor Horton" }), null);
assert.equal(parseBoardMotion({ ...motion, result: "APPROVED (4-0-1)" }), null);
assert.equal(parseBoardMotion({ ...motion, seconder: motion.mover }), null);
assert.equal(meetingRollCalls({ ...event, minutesUrl: minutes[1].minutesUrl }).length, 0);
assert.equal(meetingRollCalls({ ...event, meetingRecordId: "meeting-carson-city-school-district" }).length, 0);

const profiles = records("nevada-community-officials").map(row => ({ id: row.id, name: row.name, jurisdictionName: row.jurisdiction, officeTitle: row.office }));
const lisa = profiles.find(row => row.name === "Lisa Schuette")!;
assert.equal(boardMember({ ...lisa, officeTitle: "Supervisor, Ward 1" }), undefined);
const sch = boardActions(boardMember(lisa)!);
assert.equal(sch.length, count);
const plateau = sch.find(row => row.date === "2026-11-05" && row.item === "12.b")!;
assert.deepEqual([plateau.page, plateau.role, plateau.choice, plateau.tally], [6, "Moved", "Yes", "Approved 4–1"]);
const white = boardActions(board.find(member => member.surname === "White")!);
assert.equal(white.find(row => row.id === plateau.id)?.choice, "No");
assert.ok(!white.some(row => row.date === "2026-07-02"));
assert.ok(boardActions(board[0]).some(row => row.choice === "Abstained"));
const coverage = records("nevada-financial-coverage");
const finance = coverage.find(row => row.name === lisa.name && row.entityType === "official")!;
assert.equal(resolveFinanceOfficialId(coverage, lisa), finance.entityId);
assert.equal(resolveFinanceOfficialId([finance, { ...finance, entityId: "duplicate" }], lisa), null);
assert.equal(resolveFinanceOfficialId([{ ...finance, entityType: "candidate" }], lisa), null);
assert.equal(resolveFinanceOfficialId([finance], { ...lisa, jurisdictionName: "Reno, Nevada" }), null);
assert.equal(resolveFinanceOfficialId([finance], { ...lisa, officeTitle: "Supervisor, Ward 3" }), null);
assert.equal(resolveFinanceOfficialId([{ ...finance, campaignFinance: { snapshot: {}, matchConfidence: 0.8 } }], lisa), null);
console.log({ meetings: minutes.length, motions: count, archiveReplay: replay, profilesMatched: profiles.filter(p => resolveFinanceOfficialId(coverage, p)).length });
