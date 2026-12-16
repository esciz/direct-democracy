// Worker-only evidence check for the fixed December review. Does not publish, infer votes or approve drafts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PublicMeetingItemRecord } from "../lib/public-meetings/types";
import { checkCarsonSources, letters, read, single, verifyAnchors } from "./lib/carson-review-evidence";
import batch from "./fixtures/carson-review-50.json";

type Document = typeof batch.documents[keyof typeof batch.documents];
const docs: Record<string, Document> = batch.documents;
type Citation = { doc: string; first: number | null; last: number | null };

async function verify() {
  const output = path.resolve(".local/carson-review-50");
  const { text, files } = await checkCarsonSources(docs, output);
  for (const [key, d] of Object.entries(docs)) {
    if ("presentation" in d) {
      for (const { page } of d.presentation.evidence) {
        assert(batch.items.some(i => i.support.some(r => r.doc === key && r.first <= page && r.last >= page)), key + " slide not cited");
      }
    }
  }
  const selected = new Set(batch.items.map(i => i.itemId));
  assert(batch.items.length === 50 && selected.size === 50 && batch.reviewStatus === "needs_human_review");
  const items = Map.groupBy(read<PublicMeetingItemRecord[]>("public-meeting-items").filter(i => selected.has(i.id)), i => i.id);
  const crossChecks = new Set<string>();
  let citationCount = 0;
  for (const [index, row] of batch.items.entries()) {
    const id = "Review #" + row.number;
    const item = single(items.get(row.itemId), id);
    const agenda = docs[row.agenda.doc];
    assert(row.number === index + 1 && row.reviewStatus === batch.reviewStatus && item.meeting_id === row.meetingId &&
      item.item_number === row.itemNumber && item.source_url === agenda.sourceUrl && item.source_document_hash === agenda.sha256 &&
      agenda.meetingId === row.meetingId && agenda.day === row.day && (item.source_page ?? null) === row.agenda.first, id + " item changed");
    for (const ref of [row.agenda, ...row.support, ...row.minutes, ...row.context] as Citation[]) {
      const d = docs[ref.doc];
      assert(d && (d.pages === null ? ref.first === null && ref.last === null :
        Number.isSafeInteger(ref.first) && Number.isSafeInteger(ref.last) && ref.first! >= 1 && ref.last! >= ref.first! && ref.last! <= d.pages), id + " invalid reference");
      citationCount++;
    }
    for (const ref of [...row.support, ...row.minutes]) {
      const d = docs[ref.doc];
      assert.equal(d.day, row.day, id + " date mismatch");
      if ("presentation" in d) {
        assert(row.body === "School Board" && [row.agenda, ...row.support].some(r => r.doc === d.presentation.packet)
          && d.presentation.evidence.some(s => s.page === ref.first) && d.presentation.evidence.some(s => s.page === ref.last),
          id + " unrelated presentation");
      }
      if (d.meetingId === row.meetingId) continue;
      // The city and district meeting IDs stay distinct. No date-only join.
      const packet = row.support.find(r => docs[r.doc].meetingId === d.meetingId && docs[r.doc].type === "agenda");
      assert(row.body === "School Board" && packet && agenda.pages === 3, id + " unsupported second owner");
      assert.deepEqual(text.get(row.agenda.doc), text.get(packet.doc)?.slice(0, 3), id + " school notices differ");
      crossChecks.add(row.meetingId);
    }
    const first = row.agenda.first ? row.agenda : row.support[0];
    const heading = text.get(first.doc)?.[first.first! - 1] ?? "";
    const label = row.itemNumber.replace(".", "\\.");
    assert(new RegExp(`(?:^|\\s)${label}\\.?(?:\\s|$)`, "i").test(heading), id + " item label absent");
    if (!row.agenda.first) {
      const staff = row.support[1];
      const staffFile = files[staff.doc];
      assert(staffFile && docs[staff.doc].type === "packet", id + " missing staff report");
      const page = String(staff.first);
      const report = execFileSync("pdftotext", ["-layout", "-f", page, "-l", page, path.resolve(output, decodeURIComponent(staffFile)), "-"],
        { encoding: "utf8", timeout: 15000, maxBuffer: 500_000 });
      assert(letters(report).startsWith(letters("Agenda Item No " + row.itemNumber + " Staff Report")), id + " wrong staff report");
    }
    const scheduled = row.status === "scheduled";
    assert.equal(scheduled, row.day > batch.asOf, id + " time status");
    assert.equal(row.minutes.length === 0, scheduled, id + " minutes coverage");
    if (scheduled) { assert.equal(row.minutesAnchors.length, 0); continue; }
    assert(row.minutes.every(ref => docs[ref.doc].type === "minutes" && ref.doc === row.minutes[0].doc));
    const record = row.minutes.flatMap(ref => text.get(ref.doc)!.slice(ref.first - 1, ref.last)).join(" ");
    assert(row.minutesAnchors.length >= (row.status === "discussion" ? 1 : 2), id + " missing evidence");
    verifyAnchors(record, row.minutesAnchors, id);
    if ("relatedAction" in row && row.relatedAction) {
      const other = row.relatedAction;
      assert(docs[other.doc].type === "minutes" && row.context.some(c => c.doc === other.doc &&
        c.first && c.first <= other.first && c.last && c.last >= other.last), id + " missing related record");
      verifyAnchors(text.get(other.doc)!.slice(other.first - 1, other.last).join(" "), other.anchors, id + " related action");
    }
    if (row.status === "consent") {
      const list = record.match(/approve the Consent Agenda consisting of items (.*?)all as presented/i)?.[1];
      assert(list && new RegExp(`\\b${label}\\b`, "i").test(list), id + " missing from consent motion");
    }
    if (row.status !== "discussion") {
      const tally = row.outcome.match(/\b\d+–\d+\b/)?.[0];
      assert(tally && row.minutesAnchors[1].includes(tally.replace("–", "-")), id + " vote mismatch");
    }
  }
  // A self-contained review copy lives outside the app and any generated public feeds.
  const template = readFileSync("scripts/fixtures/carson-review.html", "utf8");
  const data = JSON.stringify({ ...batch, files }).replaceAll("<", "\\u003c");
  const target = path.join(output, "index.html");
  mkdirSync(output, { recursive: true });
  const temp = target + "." + process.pid + ".tmp";
  writeFileSync(temp, template.replace("/*REVIEW_DATA*/", () => data));
  renameSync(temp, target);
  const discussion = batch.items.filter(r => r.status === "discussion").length;
  const scheduled = batch.items.filter(r => r.status === "scheduled").length;
  console.log(JSON.stringify({ asOf: batch.asOf, sources: Object.keys(docs).length, pdfs: text.size, citations: citationCount,
    matchesAcrossSchoolProviders: crossChecks.size, items: batch.items.length, actions: batch.items.length - discussion - scheduled,
    discussion, scheduled, status: batch.reviewStatus }, null, 2));
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
