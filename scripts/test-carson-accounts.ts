import assert from "node:assert/strict";
import { csvFields, reconcile, type Entry } from "./lib/carson-checkbook";
import { readCommitments } from "./lib/carson-construction";
import { billPeriod, readBills, readCheck, reconcileChecks, yearEnd } from "./lib/carson-accounts";

// Synthetic register with a credit, sub-dollar amount, void, early clearance
// and a disbursement dated one day after the source was printed.
const row = { number: "8.a", day: "2026-02-19", text: "For the period of January 5, 2026, through February 6, 2026." };
const title = "City of Carson City AP CHECK RECONCILIATION REGISTER";
const date = "Report generated: 02/05/2026";
const pages = [
  "Packet",
  "Agenda Item No: 8.a STAFF REPORT Report To: Board of Supervisors Meeting Date: February 19, 2026 " + row.text +
    " Accounts Payable & Wire Transfers $32.51 Payroll Checks and Direct Deposits $2,450.25",
  "Attachments",
  [title,"FOR CASH ACCOUNT: 999 101000 FOR: All Except Stale",
    "CHECK # CHECK DATE TYPE VENDOR NAME UNCLEARED CLEARED BATCH CLEAR DATE",
    "171 01/12/2026 PRINTED 000100 SAMPLE COMPANY 20.12 1 01/11/2026",
    "172 02/01/2026 MANUAL 000100 SAMPLE COMPANY .39",
    "173 02/02/2026 WIRE 000101 SAMPLE COMPANY -3.00",
    "174 02/03/2026 VOID 000102 SAMPLE COMPANY 5.00",
    "175 02/06/2026 PRINTED 000103 SAMPLE COMPANY 10.00",
    "5 CHECKS CASH ACCOUNT TOTAL 12.39 20.12",date+" Page 1"].join("\n"),
  title+" UNCLEARED CLEARED 5 CHECKS FINAL TOTAL 12.39 20.12 ** END OF REPORT ** "+date+" Page 2",
  "City of Carson City CURRENT CHECK REGISTER - BIWEEKLY WARRANT: 260102 12/05/2025 to 12/18/2025 CHECK DATE: 01/02/2026 ** TOTAL CHECK(S) 450.25",
  "City of Carson City DEDUCTIONS REPORT BY TYPE: BIWEEKLY WARRANT: 260102 PAY PERIOD: 12/05/2025 TO 12/18/2025 CHECK DATE: 01/02/2026 DEDUCTION: 9999 DIRECT DEP TOTAL 40.00 0.00 GRAND TOTAL 2,000.00 0.00",
  "Agenda Item No: 8.b",
];
const { report, checks } = readBills(pages,row);
assert.equal(report.totalCents,3251);
assert.equal(report.clearedCents,2012);
assert.equal(report.outstandingCents,739);
assert.equal(report.issuedCents,2751);
assert.equal(report.voidCents,500);
assert.equal(report.earlyClearCount,1);
assert.equal(report.postdatedCount,1);
assert.equal(report.payrollCents,245025);
assert.equal(report.payrollStatedCents,report.payrollCents);
assert.deepEqual(report.outside,["2026-01-02"]);
assert(!JSON.stringify(report).includes("SAMPLE COMPANY"));
const change = (from: string, to: string) => pages.map(p=>p.replace(from,to));
assert.equal(readBills(change("$2,450.25","$2,450,25"),row).report.payrollStatedCents,null);
assert.equal(readBills(change("$32.51","$30.00"),row).report.statedCents,3000);
for (const [from,to] of [
  ["02/06/2026","02/07/2026"],["02/01/2026","02/31/2026"],["174 02/03","175 02/03"],
  ["VOID 000102","UNKNOWN 000102"],["20.12 1","21.12 1"],["02/05/2026 Page 1","02/05/2026 Page 9"],
  ["5 CHECKS FINAL","6 CHECKS FINAL"],["BATCH CLEAR DATE","AMOUNT"],["** TOTAL CHECK(S)","** SUBTOTAL"],
  ["REPORT Report To: Board of Supervisors","REPORT Report To: Board of Health"],
]) assert.throws(()=>readBills(change(from,to),row),from);
assert.throws(()=>readCheck("17 02/01/2026 PRINTED 000100 EXAMPLE 20.00 30.00",1,row.day));
assert.throws(()=>reconcileChecks([...checks,checks[0]],billPeriod(row.text),row.day));
assert.throws(()=>yearEnd(pages,pages));
const example = [
  "Construction commitments as of June 30, 2026", "Project Name Number Vendor Name Bid Award",
  "Project C 26300001 Supplier $ 1,026 $ - $ 1,026", "Project D 26300002 Supplier 512 500 12",
  "$ 1,537 $ 499 $ 1,038","Other Commitments","Ignore project 26300003",
].join("\n");
const {entries,printed,sums} = readCommitments(example);
assert.equal(entries.length,2);
assert.equal(entries[0].completed,0);
assert.deepEqual(printed,{bid:1537,completed:499,remaining:1038});
assert.deepEqual(sums,{bid:1538,completed:500,remaining:1038});
for (const [before,after] of [["26300002","26300001"],["500 12","500 13"],["1,026","1,02,6"],["2026","2025"],["$ 499","$ 498"]])
  assert.throws(()=>readCommitments(example.replace(before,after)));
assert.deepEqual(csvFields('1,"Perkins, ""A""",,5,'),["1",'Perkins, "A"',"","5",""]);
for (const bad of ['bad"field,1','"no close','"end"tail']) assert.throws(()=>csvFields(bad));
// A posted credit reduces the total. Invoice count and account splits
// must not affect the number of distinct checks.
const entry:Entry={key:"one",fy:2026,day:"2026-01-13",check:"171",vendor:"000100",name:"SAMPLE COMPANY",
  invoice:"991",org:"123",object:"500",description:"Sample",status:"Paid",cents:2600};
const credit={...entry,key:"two",invoice:"992",cents:-588,fy:2024};
const paid=[entry,credit,{...entry,key:"three",check:"0",cents:400}];
const matched=reconcile(checks,paid);
assert(!matched.groups.has("0"));
assert.equal(matched.summary.matched,1);
assert.equal(matched.summary.matchedCents,2012);
assert.equal(matched.summary.matchedLines,2);
assert.equal(matched.summary.earlierYears,1);
assert.equal(matched.summary.absent,3);
assert.equal(matched.summary.voids,1);
for(const [field,mod,state] of [["vendor","000101","vendor"],["status","Approved","status"],
  ["status","Void","status"],["cents",-589,"amount"],["check","0","amount"]] as const) {
  const changed=reconcile(checks,[entry,{...credit,[field]:mod}]);
  assert.equal(changed.audited.get("171")?.state,state);
  assert.equal(changed.summary.matchedCents,0);
  assert.equal(changed.summary.differences,1);
}
assert.throws(()=>reconcile([checks[0],checks[0]],paid));
console.log("Carson City register, construction, signed payments and matching safeguards passed.");
