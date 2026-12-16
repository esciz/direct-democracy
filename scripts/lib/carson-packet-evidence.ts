import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { popplerPages } from "../../lib/public-meetings/pdf-pages";
import type { PublicMeetingRecord as Meeting } from "../../lib/public-meetings/types";
import { meetingMoney, type MoneyReference } from "../../lib/public-meetings/meeting-money";

export type Source = { url: string; content: string; documentId: string; hash: string; textHash: string; path: string;
  pageCount?: number | null; flagged: number[] | null };
export type ReadSource = (m: Meeting, type: "agenda" | "minutes" | "packet", url: string | null) => Source | undefined;
export type Citation = Pick<Source, "url" | "documentId" | "hash" | "textHash"> & { first: number; last: number };
export type Fiscal = Citation & { headline: string; note: string; budgeted: boolean; checkedPages: number[]; caution?: string };
export type Draft = Citation & { hostDay: string; item: string };
const stamp = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

// These are the exact public packets used for the hand-checked examples. A
// replacement needs a fresh page check, even if the URL stays the same.
const hashes: Record<string, string> = {
  "2026-05-21": "53b5ef8719445b99b73a40c053cf19f5431c59135ed6ef844531fd55dfeddddf",
  "2026-05-26": "8f6f69b55dabe6cb562a7f69a88fbf9903a90eaf6835e04e6615ffa9698a5550", // District agenda and budget
  "2026-12-08": "58112404431442a69408df147be4570ad0b895a9bc179083dd38ac86c441010b", // District amendment packet
  "2026-10-01": "93222b7aa376ef890c295599a2090786008e32bad3ba9671ed8b6e5333583ad0",
  "2026-10-15": "86508162c6205633440b9dc14280b71e29e0010541099dd334da683212c24632",
  "2026-11-05": "55d414eeef7a691456792be2bedcb15be91e05167b8e08c5cf822a6207d7a970",
  "2026-12-15": "90a3c3a79df962488b56470995036b43093bc4db9cb37d1e9e1728245661582b",
  "2026-12-17": "7c9c28cadf41b64cf583f470f4bb86504f392eab4719854f731f1e8e5d4e24f0",
};

export function checkedPages(day: string, source: Source | undefined, first: number, last: number, shortClosing = false) {
  assert(source && source.hash === hashes[day] && source.flagged, "Recheck packet " + day);
  const { url, hash, textHash, documentId } = source;
  const compact = (s: string) => s.replace(/\s/g, "");
  let pages = popplerPages(source.content, source.pageCount);
  // This district sidecar drops the final separator after blank page 344.
  // Require a full native comparison before using any page in this edition.
  if (!pages && day==="2026-12-08" && source.pageCount===344) {
    const full = execFileSync("pdftotext", ["-layout", source.path, "-"],
      { encoding: "utf8", timeout: 30000, maxBuffer: 16_000_000 });
    pages = popplerPages(full, source.pageCount);
    assert(pages && !pages.at(-1)!.trim());
    assert.deepEqual(source.content.split("\f").map(compact), pages.map(compact));
  }
  assert(pages && first > 0 && first <= last && last <= pages.length);
  const native = popplerPages(execFileSync("pdftotext", ["-layout", "-f", String(first), "-l", String(last), source.path, "-"],
    { encoding: "utf8", timeout: 15000, maxBuffer: 2000000 }), last - first + 1);
  assert(native);
  const texts = native.map((p, i) => {
    const n = first + i;
    // Two short sheets were visually checked against the pinned PDF.
    assert(!source.flagged!.includes(n) || shortClosing && n === 16 && day === "2026-12-15" ||
      n === 578 && day === "2026-05-21" && /Explanation of Fiscal Impact/.test(p));
    assert(compact(p).length > 95 && compact(p) === compact(pages[n - 1]), day + " p." + n + " text changed");
    return p.replace(/\s+/g, " ").trim();
  });
  return { cite: { first, last, documentId, url, hash, textHash }, texts };
}

export function draftMinutes(target: string, body: string, hostDay: string, item: string, first: number, last: number, source?: Source): Draft {
  const { cite, texts } = checkedPages(hostDay, source, first - 1, last, body === "Planning Commission");
  const cover = texts.shift()!.toLowerCase();
  assert(cover.startsWith("agenda item no: " + item.toLowerCase() + " staff report") &&
    cover.includes("meeting date: " + stamp(hostDay).toLowerCase()) &&
    cover.includes("approve the minutes") && cover.includes(stamp(target).toLowerCase()) && target < hostDay);
  assert(texts.some(p => /\bdraft minutes\b/i.test(p)) || /draft minutes/.test(cover));
  for (const p of texts) {
    const header = p.slice(0, 152).toLowerCase();
    assert(header.includes(stamp(target).toLowerCase()) && header.includes(("Carson City " + body).toLowerCase()));
  }
  assert(texts.some(p => /adjourned/i.test(p)) && /are so approved/i.test(texts.at(-1)!));
  return { ...cite, first, item, hostDay };
}

// Amounts in the agenda can be individual bids, overlapping components or
// recurring charges. Reconcile only a scoped relationship stated by staff.
type Case = [day: string, item: string, start: number, fiscalPage: number, title: string, anchor: string, note: string, caution?: string];
const cases: Case[] = [
  ["05-21","26.a",576,578,"Redevelopment · proposed recommendation","FY 2027 Redevelopment Budget",
    "The Authority considered recommending $6,938,803 from the revolving fund. Supervisors considered the same amount in item 30.a. Count it once.",
    "The title mentions both FY 2026 and FY 2027. The fiscal explanation and the board resolution refer to FY 2027. Separate Authority minutes are still missing."],
  ["05-21","30.a",579,580,"Redevelopment · board authorization","included in the FY 2027 Redevelopment budget",
    "The board resolution concerns the same $6,938,803 as item 26.a. The 13 lines in the proposed schedule add to that figure, including $5,400,000 for courthouse redesign. Actual disbursements require spending records."],
  ["10-01","10.a",101,102,"Childhood lead prevention grant","$157,000 to 130,000",
    "Returning $27,000 would lower both grant revenue and planned expenses from $157,000 to $130,000. The same reduction appears twice in the proposal."],
  ["10-01","11.a",151,152,"Purchasing card rebates","$100,000 in revenue",
    "Staff estimates about $100,000 in General Fund revenue. The prior-year rebates are comparisons."],
  ["10-01","11.b",182,183,"Environmental health software","$60,150.00",
    "The $131,893.70 limit spans several years. Staff lists $60,150 in FY 2027 costs covered by existing funds and grants. Later licenses draw on budgeted funds and technology fees. Douglas County shares costs."],
  ["10-01","11.c",218,219,"Forensic support services","$179,730",
    "The $183,227 ceiling equals the listed FY 2027 budget. That is $3,497 above the $179,730 annual charge in FY 2026."],
  ["10-01","11.d",232,233,"Conflict counsel","$0 remaining",
    "The $794,172 contract runs through June 2029. Staff anticipates $192,000 for FY 2027 and expects state reimbursement.",
    "The budget box says yes, yet the report lists $0 remaining. Verify the budget increase and actual reimbursement."],
  ["10-01","15.a",307,309,"Quill water plant · engineering","$587,399",
    "Contract 20300294 adds up to $579,993 for engineering support. The $3,177,308 revised cap already includes the increase. Staff cites $587,399 available in Water Fund project P350521004."],
  ["10-01","15.b",396,397,"Quill water plant · contingency","$1,532,462",
    "Contract 25300022 adds $580,000 in contingency authority as needed, within a revised $23,396,500 cap. Staff cites $1,532,462 available for the same Water Fund project.",
    "Staff lists $171,260 remaining plus $580,000 requested. That yields $751,260, which is $1,260 above the stated $750,000 target. Confirm the exact balance."],
  ["10-01","15.c",475,476,"Quill water plant · inspection","$908,579",
    "Contract 25300256 adds $321,180 for expanded services and extends the term through December 2027. Its revised cap is $921,263. Staff cites $908,579 available for the same Water Fund project."],
  ["10-15","8.a",20,20,"Emergency response trailer","$3,000",
    "The $3,000 figure values a donated trailer. Staff reports no fiscal impact."],
  ["10-15","10.b",109,110,"Storm drain easement","$23,831",
    "Staff identifies a $7,265 annual cost against $23,831 available in the Stormwater Fund. The rate can change every five years."],
  ["10-15","11.a",132,133,"GIS software licenses","$66,600",
    "Five accounts would cover $66,600 for FY 2027. Staff expects separate budgets in the following two years. The three-year limit is $199,800."],
  ["10-15","11.b",166,167,"Mobile traffic barriers","$300,000",
    "The $294,357.80 purchase request depends on a proposed $300,000 budget increase for both grant revenue and the equipment account."],
  ["10-15","11.c",196,197,"Upper aquatic facility roof","$1,225,268.84",
    "Staff confirms a combined $1,225,268.84 cap against $1,724,204 available. The $491,700.84 materials limit is separate from $733,568 for installation. Installation already includes $66,688 in contingency."],
  ["11-05","7.a",16,17,"Ordinance drafting services","$90,000 and $150,000",
    "Eight months at $11,250 plus twelve at $12,500 reconcile to the $240,000 General Fund limit. The first annual rate applies for only eight months."],
  ["11-05","7.b",24,25,"Acting department chief","$293,573",
    "The FY 2027 position budget includes $163,251 in base salary within $293,573 for pay and benefits. The report ties interim pay to the previous chief’s salary."],
  ["11-05","7.c",27,28,"Collective bargaining counsel","$2,162,926",
    "The proposed hourly limit is $650. The full engagement is capped at $100,000. Staff expects to increase the Insurance Fund professional services budget from working capital."],
  ["11-05","9.a",58,59,"Community Center roof","$382,596",
    "Capital projects would cover up to $1,599,211.30 and a block grant $382,596. Together they cover the $1,981,807.30 limit, including $180,164.30 in contingency.",
    "The comparison table on p. 59 lists a base bid $2 higher than the agenda. The bid schedule on p. 61 supports $1,593,423, which reconciles with the alternate and contract total."],
  ["11-05","9.b",128,129,"Aquatic facility moisture repairs","$307,599",
    "The $269,000 award plus $26,900 contingency gives a $295,900 limit, $20,900 above the original $275,000 budget. Staff identifies savings and reports $307,599 available."],
  ["11-05","10.a",191,192,"Federal technology grant","$450,000",
    "The grant would add $450,000 each to revenue and expenses. No local match is required through January 2028. Ongoing costs after the grant remain an open question."],
];

export function fiscalCase(day: string, number: string, source: Source | undefined, amounts: MoneyReference[]): Fiscal | undefined {
  const found = cases.find(c => "2026-" + c[0] === day && c[1] === number);
  if (!found) return;
  const [, , first, last, headline, anchor, note, caution] = found;
  const { cite, texts } = checkedPages(day, source, first, last);
  const board = day === "2026-05-21" && number === "26.a" ? "Redevelopment Authority" : "Board of Supervisors";
  assert(texts[0].startsWith("Agenda Item No: " + number + " STAFF REPORT Report To: " + board + " Meeting Date: " + stamp(day)), headline);
  const fiscal = texts.at(-1)!;
  assert(fiscal.includes("Explanation of Fiscal Impact") && fiscal.includes(anchor), headline);
  const budget = texts.join(" ").match(/Is it currently budgeted\? (Yes|No)/i);
  assert(budget, headline);
  const checked = texts.join(" ");
  for (const figure of amounts) assert(checked.includes(figure.amount), headline + " " + figure.amount);
  const checkedPagesList = texts.map((_, i) => first + i);
  if (day === "2026-11-05" && number === "9.a") {
    const bid = checkedPages(day, source, 61, 61).texts[0];
    assert(bid.includes("$1,593,423.00") && fiscal.includes("$1,593,425"));
    checkedPagesList.push(61);
  }
  if (day === "2026-05-21" && number === "30.a") {
    const schedule = checkedPages(day, source, 581, 582).texts.join(" ");
    const lines = meetingMoney(schedule.split("capital improvement projects:").at(-1)!);
    assert(lines.length === 13 && lines.every(line => line.cents) && lines.some(line => line.amount === "$5,400,000"));
    const total = lines.reduce((sum, line) => sum + BigInt(line.cents!), BigInt(0));
    assert.equal(total.toString(), amounts[0].cents);
    checkedPagesList.push(581, 582);
  }
  return { ...cite, checkedPages: checkedPagesList, headline, budgeted: budget[1].toLowerCase() === "yes", note, caution };
}
