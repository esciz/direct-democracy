// The June 30 schedule is cumulative contract activity in whole dollars.
// Its "bid award" column sometimes includes contingency. Never use it as
// either a generic spending limit or a sum of payments.
import assert from "node:assert/strict";
import { evidence, prior, type Award } from "./carson-awards";
import type { Motion } from "./carson-decisions";

type Row = { id: string; day: string; number: string; text: string; motion?: Motion;
  minutes?: {url: string} | null; amounts: { cents: string | null }[] };
type Project = {
  title: string; vendor: string; award: Award | null; note: string;
  basis: "base" | "rounded_limit" | "above_limit" | "unverified";
};
const normalize = (s: string) => s.replace(/\s+/g," ").trim().toUpperCase();

function amounts(text: string) {
  const parts = text.replaceAll("$","").trim().split(/\s+/).slice(-3);
  assert.equal(parts.length,3);
  const [bid, completed, remaining] = parts.map((s,i) => {
    if (s === "-" && i === 1) return 0;
    assert(/^\d{1,3}(?:,\d{3})*$/.test(s), "Unexpected construction figure " + s);
    return Number(s.replaceAll(",",""));
  });
  assert.equal(bid,completed + remaining);
  return { bid, completed, remaining };
}

export function readCommitments(page: string) {
  const [raw,end] = page.split("Other Commitments");
  assert(end && normalize(raw).includes("CONSTRUCTION COMMITMENTS") && normalize(raw).includes("AS OF JUNE 30, 2026") &&
    normalize(raw).includes("PROJECT NAME NUMBER VENDOR NAME BID AWARD"));
  const lines = raw.trim().split("\n");
  const printed = amounts(lines.pop()!);
  const entries = lines.flatMap((line,i) => {
    const match = line.match(/\b\d{8}\b/g);
    if (!match) return [];
    assert.equal(match.length,1);
    return [{ contract: match[0], ...amounts(line), context: normalize(lines.slice(Math.max(0,i-2),i+1).join(" ")) }];
  });
  assert.equal(new Set(entries.map(e=>e.contract)).size,entries.length);
  const sums = entries.reduce((s,e) => ({ bid:s.bid+e.bid, completed:s.completed+e.completed, remaining:s.remaining+e.remaining }),
    {bid:0,completed:0,remaining:0});
  return { entries, printed, sums };
}

export function constructionReview(page: string, at: (md: string, item: string) => Row) {
  const {entries, printed, sums} = readCommitments(page);
  const linked = (md: string, item: string, contract: string, supplier: string, project: string) => {
    const r = at(md,item);
    assert(r.motion && r.minutes && r.motion.type !== "recommendation" && r.motion.action.includes("approve") &&
      [contract,supplier,project].every(x => normalize(r.text).includes(normalize(x))), "Recheck " + contract);
    const [base,extra,limitCents] = r.amounts.map(a=>Number(a.cents));
    assert(r.amounts.length === 3 && base > 0 && extra > 0 && base + extra === limitCents &&
      entries.find(e=>e.contract===contract)!.bid * 100 === base);
    return { day:r.day, item, contract, limitCents, board:"Board of Supervisors", rowId:r.id,
      url:r.minutes.url, first:r.motion.first, last:r.motion.last, tally:r.motion.tally };
  };
  const granite = prior("2658","16.c","25300330","22,485,624.52","5-0-0","Granite Construction","East William Street","8 percent contingency");
  const amendment = evidence("2709","13.b","25300330","East Williams Street","Granite Construction","13.b, 13.c, 13.d,","5-0-0");
  const pool = evidence("2728","25.a","2025-R-24","$284,841","West Appion Way","Pool filters","4-0-0");
  const farr = prior("2522","20.a","25300022","22,816,500","5-0-0","Farr Construction","Quill Water Treatment");
  const change = at("10-01","15.b");
  const [increaseCents, revisedCents] = change.amounts.map(a=>Number(a.cents));
  assert(change.motion?.type === "separate" && change.motion.action.includes("approve the increased contingency") &&
    /25300022.*Farr Construction.*Quill Water/.test(change.text) && increaseCents===58000000 && farr.limitCents+increaseCents===revisedCents);

  // Explicit exception for Granite. Only this edition and this combination
  // of supplier, project, original award and amendment justify a comparison.
  const projects = new Map<string,Project>();
  function add(contract: string, title: string, vendor: string, anchor: string, basis: Project["basis"], award: Award | null, note = "") {
    const entry = entries.find(e=>e.contract===contract);
    assert(entry && entry.context.includes(normalize(vendor)) && entry.context.includes(normalize(anchor)) && !projects.has(contract), contract);
    assert(!award || award.contract === contract || (contract==="26300330" && award === granite));
    if (basis === "rounded_limit") assert(award && Math.round(award.limitCents/100)===entry.bid);
    if (basis === "above_limit") assert(award && entry.bid * 100 - award.limitCents === 100);
    if (basis === "base") assert(award && entry.bid * 100 < award.limitCents);
    projects.set(contract,{title,vendor,basis,award,note});
  }
  add("25300022","Quill Water Treatment Plant rehabilitation","Farr Construction","Quill Water","base",farr,
    "The original limit includes $1,086,500 of contingency. On October 1 the board added $580,000, raising the limit to $23,396,500 after this snapshot. Later supplier checks lack a contract reference.");
  add("26300330","East William Street corridor","Granite","East Williams Street","rounded_limit",granite,
    "Probable match by vendor, project and rounded amount. Both the award and a later amendment give 25300330. The annual report prints 26300330, also used for a separate Lumos drainage agreement. Keep the identifiers separate.");
  add("26300228","District 1 · Airport Road and East College Parkway","Sierra Nevada","Pavement Rehabilitation","above_limit",
    prior("2804","5.C","26300228","2,466,727","5-0-0","Sierra Nevada Construction","Airport Road","$ 2,284,007","$182,720"),
    "The commission authorized $2,284,007 plus $182,720. The schedule’s award is $1 higher. Reported work is below either figure.");
  add("26300257","Roop Street reconstruction","F.W. Carson","Roop Street","base",
    prior("2818","5.C","26300257","1,941,218","4-0-0","F.W. Carson Co.","Roop Street","$1,764,744","$176,474"));
  add("26300259","West Carson pedestrian safety","Spanish Springs","Safety Improvements","base",
    prior("2818","5.B","26300259","1,759,550","4-0-0","Spanish Springs Construction","West Carson","$1,629,213","$130,337"));
  add("25300363","Landfill communication tower","Simerson","Tower","base",
    prior("2709","13.d","25300363","298,650","5-0-0","Simerson","Communication Tower","10 percent contingency"),
    "The board approved the item in a shared consent vote. The limit includes 10% contingency.");
  add("25300367","Appion Way intersection and signal","Titan Electrical","Appion Way","base",
    prior("2723","5.C","25300367","1,577,715","4-1-0","Titan Electrical","Appion Way","contingent upon Board allocation"),
    "The commission made its award conditional on additional board funding. Resolution 2025-R-24 covers several uses. The $284,841 pool cannot all be assigned to this project.");
  add("26300312","Clearview and Cochise sidewalks","ARMAC","Clearview and Cochise","base",
    linked("05-21","12.d","26300312","ARMAC","West Clearview Drive and Cochise Street"));
  add("26300272","Southeast sewer conversion · phase 9B","Rapid","Southeast Sewer","base",
    linked("04-02","11.a","26300272","Rapid Construction","Southeast Sewer Conversion Phase 9B"));
  add("26300281","Juvenile Court air handler","Simerson","Air Handler","base",
    linked("04-02","9.d","26300281","Simerson","Carson City Juvenile Court"));
  add("26300282","Landfill electrical upgrade","Summit Line","Landfill Electrical","base",
    linked("04-02","9.e","26300282","Summit Line","Landfill electrical service"));
  add("26300335","Winters softball fields · irrigation and sod","Moana Nursery","Fields Irrigation","unverified",null,
    "No separate award found in the reviewed records. The schedule supplies the bid amount only.");
  assert.equal(projects.size,entries.length);
  const contracts = [...projects].map(([contract,info]) => {
    const {bid,completed,remaining} = entries.find(e=>e.contract===contract)!;
    return {contract,...info,bid,completed,remaining,contractPaidCents:null};
  });
  return { day:"2026-06-30", page:310, printed, sums, contracts, amendment, pool,
    laterChange:{rowId:change.id,day:change.day,increaseCents,revisedCents} };
}
