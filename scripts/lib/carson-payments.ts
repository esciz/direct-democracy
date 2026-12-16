import assert from "node:assert/strict";
import { checkbook, reconcile, source, type Entry } from "./carson-checkbook";
import { sum, type Check } from "./carson-accounts";
import { prior } from "./carson-awards";
import type { Motion } from "./carson-decisions";

type Row = {id:string; day:string; number:string; text:string; motion?:Motion; amounts:{cents:string|null}[]};
type Packet = {pages:string[]; verify:(first:number,last:number)=>void};
const flat=(s:string)=>s.replace(/\s+/g," ").trim();
const amount=(rows:Entry[])=>sum(rows,r=>r.cents);
const dollars=(v:string)=>{
  assert(/^\d{1,3}(,\d{3})*\.\d\d$/.test(v));
  return Number(v.replace(/[,.]/g,""));
};

// Check the supplier's extended prices independently of the printed total.
// The customer PO field is empty. The adjacent code is a sales order.
export function tylerInvoice(pages:string[]) {
  assert.equal(pages.length,3);
  const id="CI100-00252376";
  for (const [i,p] of pages.entries()) {
    assert(flat(p).includes("Tyler Technologies, Inc.") && flat(p).includes(id+" 01/31/26 "+(i+1)+" of 3"));
  }
  assert(flat(pages[0]).includes("CARSON CITY, NV CITY OF") &&
    flat(pages[0]).includes("Net45 3/17/2026 Cust PO# Sales Order Billing Schedule SBI1000-000005762 200-2018105017"));
  const lines=pages.slice(0,2).flatMap(p=>p.split("\n").filter(s=>s.includes("$")).map(s=>{
    const hit=flat(s).match(/^\d\d\/\d\d\/\d\d .+? (\d+) \$([\d,.]+) \$([\d,.]+)$/);
    assert(hit,"Invoice row changed");
    const extended=dollars(hit[3]);
    assert.equal(Number(hit[1])*dollars(hit[2]),extended);
    return extended;
  }));
  assert.equal(lines.length,31);
  assert.equal(pages.join("\n").match(/03\/05\/2026 - 03\/04\/2027/g)?.length,lines.length);
  const totals=flat(pages[2]).match(/Subtotal \$ ([\d,.]+).*?Sales Tax \$([\d,.]+).*? Total \$ ([\d,.]+)/);
  assert(totals);
  const totalCents=sum(lines,n=>n);
  assert.equal(totalCents,dollars(totals[1]));
  assert.equal(dollars(totals[2]),0);
  assert.equal(totalCents,dollars(totals[3]));
  return {id,totalCents,lines:lines.length,po:null,issued:"2026-01-31",due:"2026-03-17",first:150,last:152};
}

export function paymentReview(checks:Check[],packet:(md:string)=>Packet,at:(md:string,num:string)=>Row,
  staffingAccounts:string[]) {
  const entries=checkbook();
  const {audited,groups,summary,periods}=reconcile(checks,entries);
  const lastCheck=checks.filter(c=>audited.get(c.id)?.state==="matched").map(c=>c.issued).sort().at(-1)!;
  const after=checks.filter(c=>c.type!=="VOID" && c.issued>lastCheck);
  assert(after.every(c=>audited.get(c.id)?.state==="absent"));
  const numbered=entries.filter(e=>e.status==="Paid"&&e.check!=="0");
  const paidThrough=numbered.reduce((last,e)=>e.day>last?e.day:last,"");
  const byVendor=Map.groupBy(numbered,r=>r.vendor);
  const used=new Set<string>();
  // Never give a whole payment to a contract when it has other lines.
  // Only explicit, reviewed business descriptions can leave the worker.
  function allocations(vendor:string, name:string, descriptions:string[], accounts:string[]) {
    const v=byVendor.get(vendor);
    assert(v?.length && v.every(e=>e.name===name),"Vendor identity changed "+vendor);
    const rows=v.filter(e=>descriptions.includes(e.description));
    assert(rows.length && rows.every(e=>accounts.includes(e.object)&&e.invoice&&/^\d+$/.test(e.invoice)));
    for(const r of rows) {
      assert(!used.has(r.key),"Distribution already used");
      used.add(r.key);
    }
    const payments=[...Map.groupBy(rows,e=>e.check)].map(([id,part])=>{
      const all=groups.get(id)!;
      assert(all.every(e=>e.vendor===vendor&&e.status==="Paid"));
      const a=audited.get(id);
      const register=a?{state:a.state,reportDay:a.check.reportDay,page:a.check.page,
        issued:a.check.issued,cleared:a.check.cleared,cents:a.check.amountCents}:null;
      const lines=part.map(e=>({key:e.key,day:e.day,fy:e.fy,invoice:e.invoice,cents:e.cents,
        account:e.org+"-"+e.object,description:e.description}));
      return {id,lines,register,allocatedCents:amount(part),allCents:amount(all),mixed:part.length!==all.length};
    }).sort((a,b)=>a.id.localeCompare(b.id));
    const years=[...Map.groupBy(rows,e=>e.fy)].map(([fy,lines])=>({fy,cents:amount(lines)})).sort((a,b)=>a.fy-b.fy);
    const paidCents=amount(rows);
    const registerCents=sum(payments.filter(p=>p.register?.state==="matched"),p=>p.allocatedCents);
    const clearedCents=sum(payments.filter(p=>p.register?.state==="matched"&&p.register.cleared),p=>p.allocatedCents);
    const invoiceCount=new Set(rows.map(r=>r.invoice)).size;
    const dates=rows.map(r=>r.day).sort();
    return {vendor,name,payments,invoiceCount,years,first:dates[0],last:dates.at(-1)!,paidCents,registerCents,clearedCents};
  }
  const april=packet("04-16"), august=packet("08-06");
  april.verify(148,152);
  august.verify(217,219);
  august.verify(222,222);
  const invoice=tylerInvoice(april.pages.slice(149,152));
  const annual=at("04-16","11.b");
  const limitCents=Number(annual.amounts[0].cents);
  assert(annual.motion?.type==="consent"&&annual.motion.tally==="5-0-0"&&annual.text.includes("Tyler Technologies")&&
    flat(april.pages[147]).includes("$251,178")&&flat(april.pages[148]).includes("Tyler FY26 Invoice "+invoice.id+".pdf")&&
    flat(april.pages[148]).includes("1010710-500433")&&limitCents===25117800);
  const tylerPaid=allocations("002057","TYLER TECHNOLOGIES INC",["1010710-500433: Munis Renewal"],["143000","500433"]);
  const [check]=tylerPaid.payments;
  assert(tylerPaid.payments.length===1 && !check.mixed && check.register?.state==="matched" &&
    check.register.issued>annual.day && check.register.cleared && tylerPaid.invoiceCount===1 &&
    tylerPaid.paidCents===invoice.totalCents && limitCents>=invoice.totalCents);
  const prepaidCents=sum(check.lines.filter(l=>l.account==="101-143000"),l=>l.cents);
  const softwareCents=sum(check.lines.filter(l=>l.account==="1010710-500433"),l=>l.cents);
  assert(prepaidCents>0 && softwareCents>0 && softwareCents+prepaidCents===invoice.totalCents);
  const tyler={...tylerPaid,rowId:annual.id,title:"Tyler Technologies · annual software support",basis:"invoice_and_account",
    invoice,limitCents,prepaidCents,softwareCents,gapCents:limitCents-invoice.totalCents};

  const sol=at("08-06","12.a");
  assert(sol.motion?.type==="consent"&&sol.motion.tally==="5-0-0"&&sol.text.includes("Solenis")&&
    flat(august.pages[216]).includes("purchase order for $22,552.98 previously made on July 1, 2026")&&
    flat(august.pages[217]).includes("amount of the PO is $25,552.98") && flat(august.pages[217]).includes("5103201-500637") &&
    flat(august.pages[218]).includes("Praestol K274FLX"));
  const [annualCents,motionCents]=sol.amounts.map(a=>Number(a.cents));
  assert(annualCents===15000000&&motionCents===2255298);
  const july=allocations("001896","SOLENIS LLC",["Praestol Qty 6 - partial rcvd","Praestol Qty 6 of 6"],["500637"]);
  const later=allocations("001896","SOLENIS LLC",["FY27 SOLENIS"],["500637"]);
  assert(july.payments.length===2&&july.invoiceCount===2&&july.paidCents===2555298&&july.payments.every(p=>
    p.register?.state==="matched"&&p.register.issued.startsWith("2026-07-")&&p.register.cleared&&p.register.cleared<sol.day&&
    p.lines.every(l=>l.account==="5103201-500637"&&l.fy===2027)));
  assert(later.payments.every(p=>p.lines.every(l=>l.account==="5103201-500637"&&l.fy===2027)));
  // This is a price illustration, not a reconstruction of the invoice.
  // "Qty 6" does not independently establish the actual delivered weights.
  const price=flat(august.pages[218]).match(/Praestol K274FLX \$(\d+\.\d\d) \/ lb\. delivered ([\d,]+) lb tote bin/);
  const exhibit=flat(august.pages[221]);
  assert(price && exhibit.includes("guaranteed maximum rate until June 30, 2027") &&
    exhibit.includes("exclusive of applicable taxes") && exhibit.includes("K 274 FLX") && exhibit.includes("1. 92/ lb 38, 400"));
  const totePounds=Number(price[2].replace(/,/g,"")), perPoundCents=dollars(price[1]);
  const scenario={totePounds,perPoundCents,sixTotesCents:6*totePounds*perPoundCents};
  const solenis={...july,scenario,rowId:sol.id,title:"Solenis · July chemical order",basis:"product_and_account",
    later,annualCents,motionCents,staffCents:2555298,po:null};
  const fy26=at("04-02","9.a");
  assert(fy26.motion && fy26.text.includes("Solenis") && Number(fy26.amounts.at(-1)?.cents)===15000000);
  const old=allocations("001896","SOLENIS LLC",["FY26 SOLENIS"],["500637"]);
  assert(old.payments.every(p=>p.lines.every(l=>l.fy===2026 && l.account==="5103201-500637")));
  const unnumbered=entries.filter(e=>e.vendor==="001896"&&e.fy===2026&&e.status==="Paid"&&e.check==="0");
  assert(unnumbered.length===1&&unnumbered[0].object==="500637");
  const priorSolenis={...old,rowId:fy26.id,title:"Solenis · FY2026 chemicals",basis:"supplier_and_fiscal_account",
    limitCents:15000000,unlinkedCents:amount(unnumbered)};

  const consent="12.c, 12.d, 12.e, 12.f,";
  const contracts=[
    {title:"Carmine Street rehabilitation",award:prior("2723","5-A","25300205","210,700","5-0-0",
      "Lumos & Associates","Carmine Street","$32,000","approve the Amendment as presented"),
      ...allocations("001131","LUMOS & ASSOCIATES, INC",["25300205 Carmine Street Rehab"],["507010"])},
    {title:"Landfill lateral expansion · engineering",award:prior("2717","12.f","25300120","927,101","5-0-0",
      "Stearns, Conrad and Schmidt","Landfill Lateral","$603,756",consent),
      ...allocations("004204","STEARNS, CONRAD AND SCHMIDT CONSULTING",["25300120 Landfill Lateral Expa"],["506503"])},
    {title:"South Carson Street landscaping",award:prior("2717","12.c","25300016","212,426","5-0-0",
      "Sunstate Companies","Landscaping Maintenance","$106,213",consent),
      ...allocations("006235","SUNSTATE COMPANIES, LLC",["25300016 S. Carson Street Land"],["500349"])},
  ].map(c=>{
    assert(c.payments.every(p=>p.lines.every(l=>l.description.startsWith(c.award.contract+" "))));
    return {...c,basis:"contract_number",gapCents:c.award.limitCents-c.paidCents};
  });
  // A project description is weaker than a contract ID. Never collapse
  // these lines into the contract-number total or absorb a generic release.
  const projectSpec=[
    ["25300022","000699","FARR CONSTRUCTION CORPORATION","QUILL WTP REHABILITATION PROJE"],
    ["26300330","000814","GRANITE CONSTRUCTION COMPANY","E. WILLIAMS ST COMPLETE STREET"],
    ["26300228","001845","SIERRA NEVADA CONSTRUCTION INC","D1 AIRPORT/COLLEGE PKWY PAVEME"],
    ["26300257","004827","F.W. CARSON CO.","ROOP ST. RECONSTRUCTION PROJEC"],
    ["26300259","003016","SPANISH SPRINGS CONSTRUCTION, INC.","Carson Vulnerable User Pedestr"],
    ["25300363","001867","SIMERSON CONSTRUCTION LLC","LANDFILL COMMUNICATION TOWERS"],
    ["26300312","000130","ARMAC CONSTRUCTION, LLC","RAC Sidewalk Improv on W. Clea"],
    ["26300272","001661","RAPID CONSTRUCTION INC","SE SEWER CONVERSION PROJECT PH"],
    ["26300335","007958","MOANA NURSERY","JOHND WINTERS SOFTBALL FIELDS"],
  ];
  const projects=projectSpec.map(([schedule,vendor,name,label])=>{
    const p=allocations(vendor,name,[label],["507010","506503","290004"]);
    const lines=p.payments.flatMap(x=>x.lines);
    const june=lines.filter(l=>l.fy<=2026);
    const capitalCents=sum(june.filter(l=>!l.account.endsWith("-290004")),l=>l.cents);
    const retentionCents=sum(june.filter(l=>l.account.endsWith("-290004")),l=>l.cents);
    const subsequentCents=sum(lines.filter(l=>l.fy===2027),l=>l.cents);
    assert.equal(capitalCents+retentionCents+subsequentCents,p.paidCents);
    return {...p,schedule,basis:"supplier_and_project",capitalCents,retentionCents,subsequentCents};
  });

  const staff=entries.filter(e=>e.status==="Paid"&&e.object==="500125"&&staffingAccounts.includes(e.org));
  const payroll=staff.filter(e=>e.fy===2026);
  const staffing={accountCents:amount(payroll),numberedCents:amount(payroll.filter(r=>r.check!=="0")),
    namedCents:amount(payroll.filter(e=>e.check!=="0"&&["001159","001157"].includes(e.vendor))),
    priorAccountCents:amount(staff.filter(e=>e.fy===2025))};
  // Expose references and both totals for follow-up, without copying
  // payee names, descriptions or personal information from the register.
  const differences=[...audited.values()].filter(a=>a.state==="amount").map(a=>{
    const {id,type,issued,reportDay,page,amountCents,cleared}=a.check;
    const invoices=[...new Set(groups.get(id)!.map(e=>e.invoice))].filter(i=>/^\d+$/.test(i));
    return {id,type,issued,reportDay,page,cleared,invoices,registerCents:amountCents,
      ledgerCents:a.ledgerCents!,deltaCents:amountCents-a.ledgerCents!};
  }).sort((a,b)=>Math.abs(b.deltaCents)-Math.abs(a.deltaCents));
  assert.equal(differences.length,summary.differences,"Review new mismatch categories");
  assert.equal(sum(differences,d=>d.deltaCents),summary.differentRegisterCents-summary.differentLedgerCents);
  const wire=audited.get("22350626");
  assert(wire?.state==="amount"&&wire.check.vendor==="002235"&&wire.check.amountCents===580811251&&wire.ledgerCents===27110000);
  return {source,differences,rows:entries.length,lastCheck,paidThrough,after:after.length,periods,summary,tyler,solenis,priorSolenis,
    contracts,projects,staffing,wire,contractPaidCents:sum(contracts,c=>c.paidCents),
    contractRegisterCents:sum(contracts,c=>c.registerCents),contractClearedCents:sum(contracts,c=>c.clearedCents)};
}
