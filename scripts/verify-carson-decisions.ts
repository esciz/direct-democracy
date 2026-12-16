// Local evidence review. Never creates a public vote or overwrites the original 50 briefs.
import assert from "node:assert/strict";
import { renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PublicMeetingItemRecord } from "../lib/public-meetings/types";
import { checkCarsonSources, letters, read, schoolMotionOffset, single, verifyAnchors } from "./lib/carson-review-evidence";
import batch from "./fixtures/carson-school-decisions.json";

const docs: Record<string, typeof batch.documents[keyof typeof batch.documents]> = batch.documents;
type Row = typeof batch.items[number];
const rowKey = (r: Row) => r.packet.slice(0, -1) + "-" + r.number;
const dayLabel = (day: string) => new Date(day).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric" });
const labels: Record<string, string> = {
  approved: "Approved", reading: "First reading", report: "Report", comment: "Public comment",
  discussion: "Discussion", no_motion: "No motion", awaiting: "Awaiting minutes",
};
function cite(key: string, first: number, last = first) {
  const doc = docs[key];
  const label = doc.type === "packet" ? "Packet" : "Minutes";
  const pages = first === last ? "p. " + first : `pp. ${first}–${last}`;
  return `[${label} ${pages}](${doc.sourceUrl}#page=${first})`;
}

async function verify() {
  const output = path.resolve("docs");
  const { meetings, text } = await checkCarsonSources(docs, output);
  const packets = Object.entries(docs).filter(([, d]) => d.type === "packet");
  const ids = new Set(packets.map(([, d]) => d.meetingId));
  const items = read<PublicMeetingItemRecord[]>("public-meeting-items-runtime").filter(i => ids.has(i.meeting_id));
  const sorted = (a: string[]) => [...a].sort();
  assert.equal(batch.reviewStatus, "needs_human_review");
  assert.equal(ids.size, 5);
  assert.equal(batch.items.length, 50);
  assert.deepEqual(sorted(items.map(i => i.id)), sorted(batch.items.map(i => i.itemId)), "Published topic set changed. Reconcile the review.");
  const rows = new Map(batch.items.map(r => [rowKey(r), r]));
  assert.equal(rows.size, items.length);
  const approvals = new Set<string>();
  const lines: string[] = [];
  let pending = 0;
  for (const [packet, d] of packets) {
    const m = single(meetings.get(d.meetingId), packet);
    const minutes = packet.slice(0, -1) + "m";
    const record = text.get(minutes);
    assert(d.day <= batch.asOf && d.bodyId === "body-carson-city-school-district-carson-city-school-district-board-of-trustees");
    assert.equal(m.minutes_url ?? null, docs[minutes]?.sourceUrl ?? null, d.day + " minutes changed. Check for a new version.");
    if (record) {
      const heading = letters("Minutes of the Meeting of the Carson City School District Board of Trustees Tuesday " + dayLabel(d.day) + " 2026");
      assert(docs[minutes].type === "minutes" && docs[minutes].meetingId === m.id && letters(record[0]).startsWith(heading),
        d.day + " wrong minutes header");
      assert(record.every(p => p.trim()), d.day + " incomplete minutes");
    }
    lines.push("## " + dayLabel(d.day) + ", 2026", "");
    if (!record) lines.push("The packet lists these topics. The approved minutes were unavailable at the last check. An agenda alone cannot establish what happened.", "");
    lines.push("| Item | Topic | Record | Evidence |", "| ---: | --- | --- | --- |");
    for (const row of batch.items.filter(r => r.packet === packet)) {
      const id = rowKey(row);
      const item = single(items.filter(i => i.id === row.itemId), id);
      const page = text.get(packet)?.[row.agendaPage - 1] ?? "";
      const lead = letters(item.title).slice(0, 32);
      assert(item.meeting_id === m.id && item.item_number === String(row.number) && item.source_page === row.agendaPage &&
        item.source_url === d.sourceUrl && item.source_document_hash === d.sha256 && lead.length >= 12 && letters(page).includes(lead) &&
        new RegExp(`(?:^|\\s)${row.number}\\.\\s`).test(page), id + " agenda label, text or source changed");
      assert(labels[row.status] && row.subject && !row.summary.includes("|"));
      const links = [cite(packet, row.agendaPage)];
      let status = labels[row.status];
      if (record) {
        const { first, last, anchors } = row;
        assert(row.minutes === minutes && first && last && first >= 1 && first <= last && last <= record.length &&
          anchors?.length && row.summary && row.status !== "awaiting", id + " missing evidence");
        const excerpt = record.slice(first - 1, last).join(" ");
        verifyAnchors(excerpt, anchors, id);
        links.push(cite(minutes, first, last));
        if (row.status === "approved") {
          assert(row.tally && anchors.length >= 2 && anchors.at(-1) === "Motion passed " + row.tally, id + " unverified tally");
          const offset = schoolMotionOffset(excerpt, anchors.at(-2)!, row.tally, id);
          const motion = minutes + "-" + (letters(record.slice(0, first - 1).join(" ")).length + offset);
          assert(!approvals.has(motion), id + " reused a different item’s vote");
          approvals.add(motion);
          status += " " + row.tally.replace("-", "–");
        } else {
          assert(!row.tally && !anchors.some(a => /motion passed/i.test(a)));
          if (row.status === "no_motion") assert(anchors.includes("No motion was provided"));
        }
      } else {
        assert(row.status === "awaiting" && !row.tally && !row.minutes && !row.summary && !row.anchors, id + " agenda-only claim");
        pending++;
      }
      let followUp = "";
      if (row.followUp) {
        const next = rows.get(row.followUp);
        assert(next && docs[next.packet].day > d.day, id + " invalid later item");
        followUp = ` See [${dayLabel(docs[next.packet].day)}, item ${next.number}](#item-${row.followUp}).`;
      }
      lines.push(`| <a id="item-${id}"></a>${row.number} | ${row.subject} | **${status}** ${row.summary}${followUp} | ${links.join(" · ")} |`);
    }
    lines.push("");
  }
  assert.equal(approvals.size, 17);
  assert.equal(pending, 8);
  const n = items.length, matched = n - pending;
  const body = [
    "# Carson City school board decision tracker", "",
    "December 13, 2026 · Local working draft awaiting human review", "",
    `Of **${n} topics** from five district packets, **${matched}** have a matching record in approved minutes. Trustees approved ${approvals.size} motions, four of them on consent agendas. The other ${matched - approvals.size} cover reports, public comment, readings, discussion or a proposal with no motion. **${pending} topics await the December 8 minutes.**`, "",
    "This is the set of topics selected for the local meeting feed. Gaps in item numbers reflect that selection. Each vote belongs to the specific motion cited. The tracker gives no individual voting records.", "",
    "## Decisions worth checking", "",
    "- [September 22, item 7](#item-0922-7) changed the proposed term of a committee appointment during the meeting.",
    "- [October 13, item 10](#item-1013-10) authorized steps toward financing. The $25.05 million figure is a ceiling for the proposed guarantee application.",
    "- [October 13, item 18](#item-1013-18) ended without a motion. The [October 27 vote](#item-1027-15) concerned a letter to a different recipient.",
    "- [December 8](#item-1208-7) includes two policy readings, a budget resolution and an evaluation. Keep outcomes open until an official record is available.", "",
    ...lines,
    "## How to check the record", "",
    "Page numbers refer to the PDF files. Some district links download the document, so use the printed page reference in the table if the viewer opens at page one. The page cited for a report or public comment may be the opening page of a longer discussion.", "",
    "Run `npm run carson:decisions` from the worker checkout to check the [saved evidence](../scripts/fixtures/carson-school-decisions.json) against the current files and rebuild this review. A changed source, new minutes or a mismatched motion stops regeneration. The [original 50 briefs](carson-review-50.md) are a separate review.", "",
  ].join("\n");
  const target = path.join(output, "carson-school-decisions.md");
  const temp = target + "." + process.pid + ".tmp";
  writeFileSync(temp, body);
  renameSync(temp, target);
  console.log({ topics: n, matched, approvals: approvals.size, pending, citations: n + matched, status: batch.reviewStatus });
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
