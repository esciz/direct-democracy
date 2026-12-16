// The audit supplies only current, non-quarantined PDFs and hash-checked
// text. Packet examples are tied to the exact edition reviewed here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { popplerPages } from "../../lib/public-meetings/pdf-pages";
import type { PublicMeetingRecord as Meeting } from "../../lib/public-meetings/types";
import { checkedPages, type ReadSource, type Draft } from "./carson-packet-evidence";
import type { Motion } from "./carson-decisions";
import { readBills, yearEnd, sum, type Check } from "./carson-accounts";
import { paymentReview } from "./carson-payments";
import { purchaseReview } from "./carson-purchases";
import { constructionReview } from "./carson-construction";
import editions from "../fixtures/carson-account-packets.json";

type Row = { minutes?: { url: string } | null; id: string; day: string; number: string; text: string; agendaHash?: string; listingId: string; motion?: Motion;
  amounts: { cents: string | null }[]; status: string };
type Listing = { id: string; day: string; body: string; draft?: Draft; broadcast?: {video: string}; video: string | null;
  proceedings: { records: { conflict: string | null; pdfHash: string; endPage: number; url: string }[] } };
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const compact = (s: string) => s.replace(/\s/g, "");

function packets(listings: Listing[], owners: Map<string, Meeting>, read: ReadSource) {
  return new Map(Object.entries(editions).map(([day, hash]) => {
    const available = listings.filter(l => l.body === "Supervisors" && l.day === day);
    assert.equal(available.length, 1);
    const meeting = owners.get(available[0].id)!;
    const doc = read(meeting, "packet", meeting.packet_url);
    assert(doc && doc.hash === hash, "Recheck changed or missing packet " + day);
    const pages = popplerPages(doc.content, doc.pageCount);
    assert(pages && doc.flagged);
    const { documentId, url, textHash } = doc;
    // A sparse final register page is usable only if the native text
    // reproduces the sidecar and its two columns tie to all individual rows.
    const verify = (first: number, last = first) => {
      const proof = popplerPages(execFileSync("pdftotext", ["-layout", "-f", String(first), "-l", String(last), doc.path, "-"],
        { encoding: "utf8", timeout: 30000, maxBuffer: 8_000_000 }), last - first + 1);
      assert(proof && proof.every((s, i) => compact(s) === compact(pages[first + i - 1])), day + " p." + first);
    };
    return [day, { id: meeting.id, cite: { day, hash, documentId, url, textHash }, pages, verify }] as const;
  }));
}
export function spendingReview(rows: Row[], listings: Listing[], owners: Map<string, Meeting>, read: ReadSource) {
  const docs = packets(listings, owners, read);
  const packet = (md: string) => docs.get("2026-" + md)!;
  function at(md: string, number: string) {
    const result = rows.filter(r => r.day === "2026-" + md && r.number === number);
    assert(result.length === 1 && result[0].agendaHash, "Check item " + md + " " + number);
    return result[0];
  }
  const annual = packet("12-17"), june = packet("06-18");
  assert(at("12-17","17.a").text.includes("Annual Comprehensive Financial Report") &&
    at("06-18","22.c").motion?.action.includes("2026-R-18"));
  annual.verify(201, 202);
  annual.verify(284, 317);
  annual.verify(346, 474);
  june.verify(1569, 1591);
  const budget = yearEnd(annual.pages, june.pages);
  const construction = constructionReview(annual.pages[309], at);
  const park = packet("05-07"), drainage = packet("05-21"), quill = packet("10-01");
  park.verify(104,107);
  drainage.verify(186,188);
  quill.verify(396,397);
  assert(flat(park.pages[103]).includes("Contract No. 26300300") && flat(park.pages[103]).includes("Sunset Park") &&
    flat(park.pages[106]).includes("Bid No. 26300330 Sunset Park Playground"));
  assert([185,187].every(i => ["Contract No. 26300330","North Carson Street Area Drainage Master Plan","Lumos"]
    .every(s => flat(drainage.pages[i]).includes(s))) && flat(drainage.pages[185]).includes("$168,000"));
  assert(flat(quill.pages[395]).includes("$22,816,500") && ["$1,086,500","$1,666,500","$171,260","$750,000","$580,000"]
    .every(s => flat(quill.pages[396]).includes(s)));
  assert(flat(annual.pages[200]).includes("Annual Comprehensive Financial Report"));
  assert(flat(annual.pages[302]).includes("911 Surcharge Fund by $4,356,009") &&
    flat(annual.pages[315]).includes("initial subscription liability was recorded in the amount of $4,742,209") &&
    flat(annual.pages[392]).includes("Capital outlay - 4,742,209 (4,742,209)") &&
    flat(annual.pages[392]).includes("Subscriptions - 4,742,209 4,742,209"));
  assert(flat(june.pages[1581]).includes("MISCELLANEOUS 876,829 876,829") &&
    flat(annual.pages[346]).includes("Miscellaneous 876,829 811,829 (65,000)"));
  const bills = rows.filter(r => r.agendaHash && /ratifying the approval of bills and other requests for payments/i.test(r.text));
  const allChecks: Check[] = [];
  const reports = bills.map(row => {
    const doc = docs.get(row.day);
    assert(doc && doc.id === row.listingId);
    const {report, checks} = readBills(doc.pages, row);
    doc.verify(report.staff, Math.max(...report.payroll.map(w => w.page)));
    allChecks.push(...checks);
    return { ...report, rowId: row.id };
  }).sort((a, b) => b.start.localeCompare(a.start));
  assert.equal(reports.length, 12);
  assert(reports.every((r, i) => !i || r.end < reports[i - 1].start), "Overlapping bills periods");
  assert.equal(new Set(allChecks.map(c => c.id)).size, allChecks.length, "Check repeated across periods");
  const warrants = reports.flatMap(r => r.payroll.map(w => w.warrant + "-" + w.kind));
  assert.equal(warrants.length, new Set(warrants).size, "Repeated payroll warrant");
  const summary = { count: allChecks.length, clearedCents: sum(reports, r => r.clearedCents),
    outstandingCents: sum(reports, r => r.outstandingCents), voidCents: sum(reports, r => r.voidCents),
    voidCount: sum(reports, r => r.voidCount), totalCents: sum(reports, r => r.totalCents),
    earlyClearCount: sum(reports, r => r.earlyClearCount), postdatedCount: sum(reports, r => r.postdatedCount) };

  // A specific supplier, chronology and even a matching quote can only
  // identify a candidate. These registers have no invoice/PO/contract ID.
  // Export only the selected corporate payees. Never publish personal rows.
  const specs: [string, string, string, string, string, number?][] = [
    ["09-03","12.b","Landfill compactor","008305","HUMDINGER EQUIPMENT LTD",137956700],
    ["09-17","13.a","Juvenile Services equipment","003906","TEK84 INC.",17900000],
    ["10-15","11.a","GIS software · ESRI","000684","ESRI",6660000],
    ["10-01","15.a","Quill · Lumos","001131","LUMOS & ASSOCIATES, INC"],
    ["10-01","15.b","Quill · Farr Construction","000699","FARR CONSTRUCTION CORPORA"],
    ["10-01","15.c","Quill · Construction Materials Engineering","000487","CONSTRUCTION MATERIALS EN"],
    ["11-05","7.a","Ordinance drafting · Anthony Law","007650","ANTHONY LAW LTD."],
    ["11-05","7.c","Bargaining counsel · Fisher & Phillips","006257","FISHER & PHILLIPS, LLP-LA"],
  ];
  packet("09-03").verify(100,102);
  packet("09-17").verify(309,310);
  packet("10-15").verify(132,133);
  assert(flat(packet("09-03").pages[101]).includes("Total USD 1,379,567.00") &&
    flat(packet("09-17").pages[308]).includes("$179,000") && flat(packet("10-15").pages[131]).includes("annual subscription fee of $66,600"));
  const selected = new Set<string>();
  const candidates = specs.map(([md, number, name, vendor, payee, expected]) => {
    const row = at(md, number);
    const ceilingCents = Number(row.amounts.at(-1)?.cents);
    const disputed = vendor === "000684";
    assert(ceilingCents > 0 && (disputed ? row.status === "hold" && !row.motion : !!row.motion));
    if (expected) assert.equal(expected * (disputed ? 3 : 1), ceilingCents);
    const checks = allChecks.filter(c => c.vendor === vendor && c.issued > row.day && c.type !== "VOID");
    assert(checks.every(c => c.name === payee && !selected.has(c.id)));
    for (const c of checks) selected.add(c.id);
    const exact = expected && checks.filter(c => c.amountCents === expected);
    if (expected) assert(exact && exact.length === 1, "Recheck supplier match " + name);
    return { rowId: row.id, name, payee, vendor, ceilingCents, disputed, expected, checks,
      contractPaidCents: null, match: expected ? "supplier_and_amount" : "supplier_only",
      clearedCents: sum(checks.filter(c => c.cleared), c => c.amountCents),
      outstandingCents: sum(checks.filter(c => !c.cleared), c => c.amountCents) };
  });

  const november = packet("11-19");
  november.verify(121,124);
  november.verify(173,174);
  november.verify(199,200);
  assert(flat(november.pages[120]).includes("at no cost to the City") &&
    flat(november.pages[121]).includes("ongoing maintenance is expected to be minimal") &&
    flat(november.pages[122]).includes("$20,000.00") && flat(november.pages[123]).includes("at its own expense"));
  const first = flat(november.pages[173]), second = flat(november.pages[199]);
  assert([first,second].every(s => s.includes("Account 5251414-500309") && s.includes("currently budgeted? Yes")));
  assert(first.includes("$125,000 in salary savings") && first.includes("remaining $50,000") &&
    second.includes("originally budgeted at $200,000") && second.includes("totaling $225,000") &&
    second.includes("negative balance of $25,000 after encumbrances") && second.includes("$100,000 from Working Capital"));
  const bureau = at("11-19","13.a"), leaf = at("11-19","13.b");
  assert.deepEqual(bureau.amounts.map(a => Number(a.cents)), [17500000,25000000]);
  assert.deepEqual(leaf.amounts.map(a => Number(a.cents)), [7500000,7500000,15000000]);
  const requested = Number(bureau.amounts[0].cents) + Number(leaf.amounts[0].cents);
  const commitments = 3 * 7500000;
  const building = { budgetCents: 20000000, commitments, requested, proposedCents: commitments + requested,
    salaryOffsetCents: 12500000, workingCapitalCents: 5000000 + 10000000,
    // Selected FY27 supplier entries on both sides of the proposed change.
    checks: allChecks.filter(c => c.vendor === "007733" && c.issued >= "2026-07-01" && c.type !== "VOID"),
    contractPaidCents: null };
  assert.equal(building.proposedCents, building.budgetCents + building.salaryOffsetCents + building.workingCapitalCents);
  assert(building.checks.every(c => c.name === "BUREAU VERITAS NORTH AMER" && !selected.has(c.id)));

  // Independent evidence for gaps stays outside the motion parser. Anchors
  // and the reviewed hashes prevent an old annotation moving to a new PDF.
  for (const [md, page, anchor] of [
    ["04-02",577,"February 20, 2026 (Item 5B)"], ["08-20",533,"February 20, 2026 (Item 5.c)"],
    ["05-21",550,"At its workshop meeting on February 20, 2026, the Board recommended the following violation schedule for short-term rentals"],
    ["05-21",550,"$500 fine 3rd violation within a 12-month period: $1000 fine 4th violation within a 12-month period: Revocation"],
    ["06-04",65,"February 20, 2026 (Item 5.D)"], ["06-04",75,"approved the final budget for FY 2026"],
    ["07-02",231,"recommended approval of the resolution by a vote of 6 – 0, 1 absent"],
    ["11-19",9,"10.a, 10.b, 11.c, and 12.a, as presented"],
  ] as const) {
    const doc = packet(md);
    doc.verify(page);
    assert(flat(doc.pages[page - 1]).includes(anchor), md + " p." + page);
  }
  assert(at("07-02","13.a").motion?.action.includes("2026-R-20") && at("07-02","13.a").motion?.tally === "4-0-0");
  assert(at("05-21","17.a").motion?.action.includes("Fiscal Year 2027") && at("11-05","12.a").motion?.tally === "4-1-0");
  const notice = listings.find(l => l.day === "2026-01-24" && l.body === "School Board");
  assert(notice);
  const school = owners.get(notice.id)!;
  const noticeDoc = read(school, "agenda", school.agenda_url);
  assert(noticeDoc && noticeDoc.hash === "25eff7d319c40d30dc3145a540caa888b913595c55debd86cf64f849906ee639" &&
    /NOTICE OF POSSIBLE QUORUM/.test(noticeDoc.content) && /no action can or will be taken/i.test(flat(noticeDoc.content)));

  type Link = { label: string; url: string; page?: number; last?: number };
  const cite = (md: string, page: number, label: string, last?: number): Link =>
    ({ label, url: packet(md).cite.url, page, last });
  const traces: {listingId: string; title: string; note: string; links: Link[]; items: string[]; kind: string}[] = [];
  function trace(md: string, kind: string, title: string, note: string, links: Link[], ...items: Row[]) {
    const hits = listings.filter(l => l.day === "2026-" + md);
    assert(hits.length === 1);
    traces.push({ listingId: hits[0].id, kind, title, note, links, items: items.map(r => r.id) });
  }
  trace("01-24", "notice", "Trustee retreat · possible quorum",
    "The notice rules out deliberation and action. Keep this date in coverage, but there is no planned vote to chase.",
    [{label:"Quorum notice",url:noticeDoc.url,page:1}]);
  trace("04-21", "event", "Employee of the Year ceremony",
    "The archive lists a recording. No business agenda or action has been established for this event.", []);
  trace("02-20", "later", "Three of six work-session items recur in later records",
    "May staff attributes a rental recommendation (5.c) to this workshop. Over 12 months the sequence was a response, $500, $1,000 and revocation. The later votes are separate. Other reports discuss grants (5.b) and special events (5.d). The workshop minutes and outcomes for 5.a, 5.e and 5.f remain open.",
    [cite("04-02",577,"Grants"),cite("05-21",550,"Rental recommendation"),cite("08-20",533,"Rental rules"),cite("06-04",65,"Special events")],
    at("08-20","17.c"),at("06-04","9.b"));
  trace("05-27", "later", "Growth Management Commission · item 6.a",
    "July staff reports a 6–0 recommendation with one absent and a correction to the first 2027 permit period. Supervisors later adopted Resolution 2026-R-20 by 4–0–0. The commission’s original wording still needs its own minutes.",
    [cite("07-02",231,"July staff history")], at("07-02","13.a"));
  trace("05-21", "later", "Redevelopment · one authorization",
    "The Authority’s recommendation and the supervisors’ resolution describe the same $6,938,803 allocation. Only the supervisors’ adoption is documented in the posted minutes. Keep the separate Authority record open.",
    [cite("05-21",581,"Allocation schedule",582)], at("05-21","30.a"));
  const pending = (md: string) => listings.find(l => l.day === "2026-" + md)?.draft;
  const plan = pending("11-02");
  if (plan) {
    assert(at("11-02","6.a").text.includes("AB-2026-0174") && at("11-05","12.a").text.includes("AB-2026-0174"));
    trace("11-02", "draft", "Lompa Lane easement · AB-2026-0174",
      "The planning draft records a 5–0–0 recommendation. The November 5 supervisors’ minutes separately record a 4–1–0 decision to approve the abandonment. Only the latter is included in the motion count.",
      [{label:"Draft recommendation",url:plan.url,page:14,last:15}], at("11-05","12.a"));
  }
  if (pending("11-13")) {
    assert(flat(annual.pages[8]).includes("accept the Canvass of the Vote") && flat(annual.pages[8]).includes("RESULT: APPROVED (4-0-0)"));
    trace("11-13", "draft", "Election canvass · item 5.a", "The draft records acceptance of the November 3 canvass by 4–0–0. The final written record is pending.",
      [cite("12-17",9,"Draft motion")]);
  }
  if (pending("11-19")) {
    assert(flat(annual.pages[10]).includes("as presented, for October 15, 2026") &&
      flat(annual.pages[11]).includes("8.a, 8.b, 8.c, 9.a, 9.b") && flat(annual.pages[12]).includes("RESULT: APPROVED (5-0-0)"));
    trace("11-19", "draft", "Bills and the October consent discrepancy",
      "The draft lists 9.a in a 5–0–0 consent motion. It also describes approval of the October 15 minutes as presented. The earlier draft omits the same two items as the posted October motion. Neither version settles the difference with the recording captions.",
      [cite("12-17",11,"Draft of November 19",13),cite("11-19",9,"Draft of October 15")]);
  }
  // The whole packet draft is already checked in draftMinutes(). Locate
  // specific passages without constructing official motion records.
  const draftItems: { id: string; titlePage: number; page: number; last: number; note: string; url: string }[] = [];
  function draftItem(md: string, number: string, titlePage: number, page: number, last: number, note: string) {
    const draft = pending(md);
    if (!draft) return;
    const row = at(md, number);
    assert(row.status === "pending" && !row.motion && titlePage >= draft.first && titlePage <= draft.last &&
      page >= draft.first && last <= draft.last && page <= last);
    draftItems.push({id:row.id,titlePage,page,last,note,url:draft.url});
  }
  draftItem("11-02","6.a",14,14,15,"Planning draft · 5–0–0 recommendation. The November 5 supervisors’ decision is separate.");
  draftItem("11-13","5.a",7,9,9,"Canvass accepted 4–0–0 in the draft.");
  if (pending("11-19")) {
    const list = flat(annual.pages[11]).match(/approve the Consent Agenda consisting of Items (.+?)\. The motion was seconded/);
    assert(list);
    const numbers = list[1].match(/\d+\.[a-z]/g);
    assert.deepEqual(numbers, ["8.a","8.b","8.c","9.a","9.b","10.a","11.a","12.a","13.a","13.b","14.a"]);
    for (const [i, n] of numbers.entries()) {
      const page = i < 6 ? 13 : i < 10 ? 14 : 15;
      assert(flat(annual.pages[page-1]).includes(n + " FOR POSSIBLE ACTION"));
      const comment = n === "9.b" ? " The draft heading drops the agenda’s no-cost language. Check maintenance obligations." :
        n === "13.a" || n === "13.b" ? " Check professional services funding under Differences." : "";
      draftItem("11-19", n, page, 12, 13, "Listed in one shared 5–0–0 consent motion in the draft." + comment);
    }
    assert(flat(annual.pages[17]).includes("comprehensively reconsidered") &&
      flat(annual.pages[20]).includes("approve the Policy as discussed on the record"));
    draftItem("11-19","16.a",15,15,18,"The fee discussion ends with reconsideration. No matching approval was located.");
    draftItem("11-19","16.b",18,21,21,"The draft reports 5–0–0 on the public art policy as discussed. The exact changes still need checking.");
  }
  const dec = listings.find(l => l.day === "2026-12-03")!;
  if (dec.broadcast?.video === "9i206PBCZyY" && !dec.proceedings.records.length) {
    const clip = (label: string, seconds: number) => ({ label, url: "https://www.youtube.com/watch?v=" + dec.broadcast!.video + "&t=" + seconds + "s" });
    trace("12-03", "caption", "Water main and easements · separate votes to check",
      "Automatic captions exclude 9.a and 9.b from consent. They describe separate 4–1 results for the water agreement and easements. Verify the terms in written minutes before attributing a decision or cost.",
      [clip("Consent · 9:45",585),clip("9.a · 40:08",2408),clip("Result · 44:33",2673),clip("9.b · 48:25",2905)]);
  }
  const schoolDay = listings.find(l => l.day === "2026-12-08");
  if (schoolDay?.video === "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id=2982" && !schoolDay.proceedings.records.length) {
    const may = listings.find(l=>l.day==="2026-05-26" && l.body==="School Board")!;
    const earlier = owners.get(may.id)!, district = owners.get(schoolDay.id)!;
    const original = checkedPages(may.day, read(earlier,"agenda",earlier.agenda_url),14,14);
    const amended = checkedPages(schoolDay.day, read(district,"packet",district.packet_url),31,32);
    const adopted = may.proceedings.records.find(r=>!r.conflict &&
      r.pdfHash==="d9ce8c0c0fba88d2670ffc9222c6bac068206d0c0dcbd8068409cd7048b13f69");
    assert(adopted && adopted.endPage>=8 && amended.texts[0].includes("estimated expenditures of $ 132,182,811"));
    const minutes = read(earlier,"minutes",adopted.url);
    assert(minutes && minutes.hash===adopted.pdfHash);
    const vote = flat(minutes.content.split("\f")[7]);
    assert(/adopt the final budget for Fiscal Year 2026-2027.+?Motion passed 6-0\./.test(vote.split("APPROVAL OF CONSENT AGENDA")[0]));
    // Both sheets are estimates, with transfers included. Keep the district
    // and the municipal accounts separate, even when their dates overlap.
    function schoolSheet(text: string) {
      const figure = (anchor: string) => {
        assert(text.includes(anchor));
        const value = text.split(anchor)[1].match(/^ \$ \(?([\d,]+)/);
        assert(value);
        return Number(value[1].replace(/,/g,""));
      };
      const revenue = figure("TOTAL REVENUE PROJECTIONS FOR FY 2027");
      const outgo = figure("OPERATING EXPENDITURES INCLUDING TRANSFERS FOR FY 2027");
      const deficit = figure("EXCESS or (DEFICIT) OF REVENUES OVER EXPENDITURES");
      assert.equal(outgo-revenue,deficit);
      assert.equal(figure("BEGINNING FUND BALANCE ON JULY 1, 2026")-deficit,figure("ENDING FUND BALANCE ON JUNE 30, 2027"));
      return {revenue,outgo,deficit};
    }
    const initial = schoolSheet(original.texts[0]), proposal = schoolSheet(amended.texts[1]);
    assert.deepEqual([initial.deficit,proposal.deficit,proposal.outgo-initial.outgo,initial.revenue-proposal.revenue,
      proposal.deficit-initial.deficit],[3918729,4373185,360693,93763,454456]);
    trace("12-08", "agenda", "School district · FY2027 amendment · item 10",
      "Trustees adopted the May budget 6–0. The December proposal increases the projected General Fund deficit from $3,918,729 to $4,373,185. That $454,456 change combines $360,693 more spending including transfers and $93,763 less revenue. These are district estimates. An automated summary reports 4–1 but describes both a recommendation and approval. The December vote and final amounts need written confirmation.",
      [{label:"May vote",url:adopted.url,page:8},{label:"May budget",url:original.cite.url,page:14},
        {label:"December proposal",url:amended.cite.url,page:31,last:32},
        {label:"City agenda",url:"https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=2982",page:2},
        {label:"Automated summary",url:"https://nevadarecord.org/carsoncity/meetings/2026-12-08-carson-city-school-board-dec-8-2026-2460fc30-ae07-4f7b-8572-da904cfba99c"}]);
  }
  if (!listings.find(l => l.day === "2026-11-17")?.proceedings.records.length) {
    assert(at("11-17","5.b").text.includes("Master Plan"));
    const host = listings.find(l=>l.day==="2026-12-15" && l.body==="Planning Commission")!;
    const planning = owners.get(host.id)!;
    const report = checkedPages(host.day,read(planning,"packet",planning.packet_url),89,90);
    assert(report.texts[0].includes("As discussed at the November 17, 2026, Planning Commission Workshop") &&
      report.texts[0].includes("staff requested the Planning Commission provide input") &&
      at("12-15","6.c").text.includes("annual Master Plan report"));
    trace("11-17", "later", "Master Plan workshop · item 5.b",
      "The December 15 staff report confirms the workshop discussion. Staff asked for input on progress, priorities and department assignments. The proposed changes in item 6.c are staff recommendations. The November minutes, commission direction and any vote are still open.",
      [{label:"Annual report",url:report.cite.url,page:89,last:90}], at("12-15","6.c"));
  }

  // Visually compared each posted closing with the earlier packet version.
  // Keep the conflict on the signed PDF even when the intended identity is clear.
  for (const [md, host, page, sha, heading, printed, note] of [
    ["01-06","02-05",19,"ad57ba7f71591661fc2e6171c5baf77b8dd6e3599a86da4cf67bd59b0febb8e6",
      "January 6, 2026","January 6, 2025","Both versions say 2026 at the top and 2025 in the approval sentence. The February correction addressed a spelling, leaving the year discrepancy in place."],
    ["06-04","09-03",154,"db31433923bf8aaa9253ed898145dfa6a7c970b7933c55a5da763ed4ae36f62c",
      "June 4, 2026","June 4, 2026","Both versions are headed Board of Health but name the supervisors at closing. The September motion explicitly identifies the June Health meeting."],
    ["09-03","12-03",470,"58b598e81da4c611daee0b48498f335b773dcc853bf91156fe58ff6bda0569b9",
      "September 3, 2026","September 3, 2026","Both versions identify Health in the header and the supervisors at closing. December 3 captions mention Health. The December written record still needs checking."],
  ] as const) {
    const doc = listings.find(l => l.day === "2026-" + md)?.proceedings.records.find(d => d.pdfHash === sha && d.conflict);
    if (!doc) continue;
    const original = packet(host);
    original.verify(page);
    const s = flat(original.pages[page - 1]);
    assert(s.startsWith("CARSON CITY BOARD OF " + (md === "01-06" ? "SUPERVISORS" : "HEALTH") +
      " Draft Minutes of the " + heading) && s.includes("The Minutes of the " + printed + ", Carson City Board of Supervisors meeting"));
    const evidence: Link[] = [cite(host,page,"Packet draft"),{label:"Posted closing",url:doc.url,page:doc.endPage}];
    if (md === "09-03" && dec.broadcast?.video === "9i206PBCZyY")
      evidence.push({label:"December captions",url:"https://www.youtube.com/watch?v=9i206PBCZyY&t=5526s"});
    trace(md, "conflict", "The discrepancy was already in the draft", note, evidence);
  }
  const renewals = purchaseReview(packet,at);
  const payments = paymentReview(allChecks,packet,at,renewals.staffing.rows.map(r=>r.account));
  assert(payments.projects.every(p=>construction.contracts.some(c=>c.contract===p.schedule)));
  return { payments, ...renewals, construction, draftItems, building, packets: [...docs.values()].map(d => d.cite), budget, reports, candidates, summary, traces,
    notice: {documentId:noticeDoc.documentId, hash:noticeDoc.hash, textHash:noticeDoc.textHash, url:noticeDoc.url} };
}
