import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { loadCarsonEvidence, selectCarsonPages } from "./lib/carson-brief-evidence";

const day = "2026-03-19";
const title = "For Possible Action: Discussion and possible action to adopt new utility assistance rules.";
const agenda = [
  "CARSON CITY CONSOLIDATED MUNICIPALITY NOTICE OF THE MEETING OF THE BOARD OF SUPERVISORS",
  "Day: Thursday Date: March 19, 2026 Time: 8:30 am",
  "1. Call to Order", "2. Treasurer", "2.a " + title, "Click Here for Staff Report",
  "2.b For Possible Action: Different topic.", "3. To Adjourn",
].join("\n");
const staff = [
  "Agenda Item No: 2.a", "STAFF REPORT", "Report To: Board of Supervisors Meeting Date: March 19, 2026",
  "Agenda Title: " + title, "Agenda Action: Formal action", "Proposed Motion", "Move to adopt.", "2",
].join("\n");
const packet = { pages: [agenda, staff, "Background and analysis.\nAttachment(s):\nOther business\n3"], url: "https://example.org/packet.pdf", sha256: "a".repeat(64) };
const header = (page: number) => "CARSON CITY BOARD OF SUPERVISORS\nMinutes of the March 19, 2026 Meeting\nPage " + page + "\n";
const minutes = { pages: [header(1) + "2.a " + title.toUpperCase(), header(2) + "RESULT: APPROVED (5-0-0)\n2.b OTHER BUSINESS\nRESULT: DENIED"],
  url: "https://example.org/minutes.pdf", sha256: "b".repeat(64) };
const report = (pages: string[]) => selectCarsonPages(day, "2.a", packet, { ...minutes, pages });
const matched = report(minutes.pages);
assert.deepEqual(matched.map(row => row.id), ["agenda-1", "staff-2", "staff-3", "minutes-1", "minutes-2"]);
assert.equal(matched.at(-1)?.text, "RESULT: APPROVED (5-0-0)");
assert.doesNotMatch(JSON.stringify(matched), /other business|different topic|denied/i);
for (const pages of [
  [...Array(8).fill(""), "Late Material\nPublic Comment\n2.a " + title + "\nRESULT: APPROVED\n2.b OTHER BUSINESS"],
  ...[0,1].map(i => minutes.pages.map((p,n) => n === i ? p.replace("March 19", "March 18") : p)),
  [minutes.pages[0].replace("utility".toUpperCase(), "PARKS"), minutes.pages[1]],
  [minutes.pages[0], header(2) + "2.a " + title + "\n2.b OTHER BUSINESS"],
  [minutes.pages[0], header(2) + "RESULT: APPROVED", "From: A resident\n2.b NEXT"],
  [minutes.pages[0], header(2) + "3. OTHER BUSINESS\nRESULT: APPROVED"],
]) {
  const result = report(pages);
  assert.ok(!result.some(p => p.role === "minutes" && /APPROVED/.test(p.text)));
}
for (const pages of [
  [agenda.replace("March 19", "March 18"), ...packet.pages.slice(1)],
  [agenda.replace("2.b", "2.a"), ...packet.pages.slice(1)],
  [agenda, staff.replace("March 19", "March 18"), packet.pages[2]],
  [agenda, staff.replace("utility", "housing"), packet.pages[2]],
  [...packet.pages, staff], [agenda, staff, staff.replace("2.a", "2.b")],
  [agenda, staff, "No explicit ending\n3"],
]) assert.throws(() => selectCarsonPages(day, "2.a", { ...packet, pages }), /evidence unavailable/);

async function main() {
  await assert.rejects(loadCarsonEvidence(day, "2.*"), /invalid date or item/);
  await assert.rejects(loadCarsonEvidence("2026-02-30", "2.a"), /invalid date or item/);
  // Production CI does not have the private archive. Opt in to the replay
  // explicitly, or run automatically when the local March packet is present.
  const archived = "data/generated/public-meeting-document-cache/d3n9y02raazwpg-cloudfront-net-carsoncity-244e7332-c3e2-11f0-a7da-005056a89546-9e/aac6bb797bc9eeac2424f0b74b125fbc53ba25172025c41ed378fc2880fe460d.pdf";
  if (process.argv.includes("--archive") || existsSync(archived)) {
    const utility = await loadCarsonEvidence(day, "17.a");
    assert.deepEqual(utility.pages.map(p => p.id), ["agenda-4", "staff-215", "staff-216", "minutes-9", "minutes-10"]);
    assert.match(utility.pages[1].text, /\$400/);
    assert.match(utility.pages.at(-1)!.text, /2026-6.*2026-7.*corrected.*APPROVED \(5-0-0\)/);
    assert.doesNotMatch(JSON.stringify(utility), /18\.a|City Hall|Lompa Ranch/i);
    const airport = await loadCarsonEvidence(day, "15.a");
    assert.deepEqual(airport.pages.map(p => p.id), ["agenda-4", "staff-195", "staff-196", "staff-197", "minutes-7"]);
    const cityHall = await loadCarsonEvidence(day, "18.a");
    assert.deepEqual(cityHall.pages.map(p => p.id), ["agenda-4", "staff-228", "staff-229", "staff-230", "staff-231",
      "minutes-10", "minutes-11", "minutes-12", "minutes-13", "minutes-14", "minutes-15", "minutes-16"]);
    assert.match(cityHall.pages[4].text, /Explanation of Fiscal Impact/);
    assert.doesNotMatch(JSON.stringify(cityHall), /2026-7|EXTERNAL|19\. BOARD OF SUPERVISORS/);
    console.log("Carson City archive passed for March 19 items 15.a, 17.a and 18.a.");
  }
  console.log("Carson evidence boundaries, dates, duplicate rejection and minutes isolation passed.");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
