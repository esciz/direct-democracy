// Renewal reports often describe prior-year activity. Require an approval
// for that same fiscal year and keep the new request in its own column.
import assert from "node:assert/strict";
import { evidence } from "./carson-awards";
import { sum } from "./carson-accounts";
import type { Motion } from "./carson-decisions";

type Item = { id: string; day: string; text: string; amounts: { cents: string | null }[]; motion?: Motion };
type Packet = { verify: (first: number, last: number) => void; pages: string[] };
const flat = (s:string) => s.replace(/\s+/g," ").trim();
function dollars(text:string) {
  if (text === "-") return 0;
  assert(/^\d{1,3}(,\d{3})*\.\d\d$/.test(text), text);
  return Number(text.replace(/[,\.]/g,""));
}

export function staffingExpenses(page:string) {
  assert(flat(page).includes("2022 Actual 2023 Actual 2024 Actual 2025 Actual Budget 2026 Actual 2027 Budget"));
  const rows = page.split("\n").filter(line=>line.includes("TEMPORARY STAFFING")).map(line=>{
    const entry = flat(line).match(/^(\d{7}) 500125 (.+?) TEMPORARY STAFFING (.+)$/);
    assert(entry);
    const numbers = entry[3].replace(/\$ /g,"").split(" ");
    assert.equal(numbers.length,7);
    const [priorCents,revisedCents,actualCents,nextCents] = numbers.slice(-4).map(dollars);
    return { account:entry[1], label:entry[2], priorCents,revisedCents,actualCents,nextCents };
  });
  assert.equal(rows.length,30);
  assert.equal(new Set(rows.map(r=>r.account)).size,rows.length);
  const totals = [sum(rows,r=>r.priorCents),sum(rows,r=>r.revisedCents),sum(rows,r=>r.actualCents),sum(rows,r=>r.nextCents)];
  const printed = flat(page).match(/\$ 566,539\.04 \$ ([\d,.]+) \$ ([\d,.]+) \$ ([\d,.]+) \$ ([\d,.]+) Contingency ([\d,.]+) \$ ([\d,.]+)/);
  assert(printed);
  assert.deepEqual(totals,printed.slice(1,5).map(dollars));
  assert.equal(totals[3]+dollars(printed[5]),dollars(printed[6]));
  return { rows, priorCents:totals[0], revisedCents:totals[1], actualCents:totals[2], nextCents:totals[3] };
}

export function purchaseReview(packet:(md:string)=>Packet, at:(md:string,number:string)=>Item) {
  function renewal(md:string,item:string,term:string,limit:number,staff:number,detail:number) {
    const r=at(md,item), doc=packet(md);
    assert(r.motion?.type==="consent" && r.motion.tally==="5-0-0" && r.text.includes(term) && r.text.includes("2027"));
    assert.equal(Number(r.amounts.at(-1)?.cents),limit*100);
    doc.verify(staff,detail);
    assert(flat(doc.pages[staff-1]).startsWith("Agenda Item No: "+item+" STAFF REPORT Report To: Board of Supervisors"));
    return { rowId:r.id, day:r.day, nextLimitCents:limit*100, staff, detail };
  }
  const temp = renewal("05-21","12.a","temporary staffing",905145,179,182);
  const tech = renewal("06-04","11.b","hardware components",2000000,75,78);
  const radio = renewal("06-18","16.f","Harris Corporation",400000,404,405);
  const motion = "RESULT: APPROVED (5-0-0)";
  const staffingVote = evidence("2709","13.a, 13.b",motion,"13.a FOR POSSIBLE ACTION","TEMPORARY STAFFING SERVICES",
    "99SWC-NV25-25408","99SWC-NV25-25409","$893,112");
  const techVote = evidence("2704","10.a, 10.b",motion,"10.a FOR POSSIBLE ACTION","HARDWARE COMPONENTS","$1,963,000","INSIGHT PUBLIC SECTOR");
  const radioVote = evidence("2717","12.g, 12.h,",motion,"12.h FOR POSSIBLE ACTION","P697-16-016","HARRIS CORPORATION","$1,000,000");
  const staffing = staffingExpenses(packet("05-21").pages[181]);
  const history = flat(packet("05-21").pages[178]);
  assert(history.includes("July 17, 2025") && history.includes("$893,112") &&
    history.includes("FY 2026 $945,113 $568,310 (as of 4/16) FY 2025 $791,313 $588,410 (final)"));
  assert.deepEqual([staffing.revisedCents,staffing.actualCents,staffing.priorCents],[94511300,56831004,63088477]);
  const table = flat(packet("06-04").pages[77]).split("FY 27 Available Budget")[0];
  const amounts = [...table.matchAll(/\$ ([\d,]+\.\d\d)/g)].map(m=>dollars(m[1]));
  const itCents = amounts.pop();
  assert(table.startsWith("FY 26 Expenditures to date") && amounts.length===5 &&
    itCents===65176400 && sum(amounts,c=>c)===itCents);
  assert(flat(packet("06-18").pages[403]).includes("$1,000,000 for FY 2026") &&
    /During FY 2026, .+?set at \$1,200,000, and the actual expenditures and encumbrances to Harris Corporation under the joinder contract did not exceed \$800,000/.test(flat(packet("06-18").pages[404])));
  const purchases = [
    { ...temp, title:"Temporary staffing", vote:{...staffingVote,item:"13.a",tally:"5-0-0"}, limitCents:89311200,
      actualCents:staffing.actualCents, cutoff:"April 16, 2026", combinedUpperCents:null,
      note:"The $945,113 revised budget exceeds the original purchase limit by $52,001. The department schedule confirms the April spending figure. A revised budget alone cannot establish a change in authority." },
    { ...tech, title:"IT hardware, software and services", vote:{...techVote,item:"10.a",tally:"5-0-0"}, limitCents:196300000,
      actualCents:itCents, cutoff:"June 4 packet · exact cutoff unspecified", combinedUpperCents:null,
      note:"The five supplier lines add up to the reported figure. The approval covers eight purchasing agreements. This comparison covers the program, with no payment assigned to a particular agreement." },
    { ...radio, title:"Harris radio equipment and services", vote:{...radioVote,item:"12.h",tally:"5-0-0"}, limitCents:100000000,
      actualCents:null, cutoff:"June 18 packet · exact cutoff unspecified", combinedUpperCents:80000000,
      note:"The 2025 vote and staff history give $1 million. The next page says $1.2 million. A later change has yet to be established. The $800,000 upper bound includes encumbrances. Actual spending is unknown." },
  ];
  return { staffing, purchases };
}
