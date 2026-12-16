// The public Open Expenditures download is a distribution ledger. An invoice
// can span accounts. A payment can cover several invoices or projects.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { sum, type Check } from "./carson-accounts";

export const source = {
  page: "https://carsoncity.spending.socrata.com/#!/view-data",
  url: "https://carsoncity.spending.socrata.com/api/ledger.csv",
  sha256: "8f0886e897a45bc5d68ab83150a00742083289529a5c13fde1d1e0dcb3954357",
  retrieved: "2026-12-14",
};
export const folder = ".local/carson-minutes/checkbook";
export const ledgerFile = folder + "/" + source.sha256 + ".csv";
export type Entry = {
  key:string; fy:number; day:string; check:string; vendor:string; name:string; invoice:string;
  org:string; object:string; description:string; status:string; cents:number;
};

// One record per physical line in this edition. Reject an unclosed quote
// instead of joining the next distribution to the wrong payment.
export function csvFields(line:string) {
  if (!line.includes('"')) return line.split(",");
  const fields:string[] = [];
  let pos=0;
  for (;;) {
    if (line[pos]==='"') {
      let value="";
      ++pos;
      for (;;) {
        const end=line.indexOf('"',pos);
        assert(end>=0,"Unclosed field");
        value+=line.slice(pos,end);
        pos=end+1;
        if (line[pos]!=='"') break;
        value+='"';
        ++pos;
      }
      fields.push(value);
    } else {
      const comma=line.indexOf(",",pos);
      const value=line.slice(pos,comma<0?undefined:comma);
      assert(!value.includes('"'),"Unexpected quote");
      fields.push(value);
      pos=comma<0?line.length:comma;
    }
    if (pos===line.length) return fields;
    assert.equal(line[pos++],",");
  }
}

export function checkbook() {
  const bytes=readFileSync(ledgerFile);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),source.sha256,"Recheck source edition");
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  let start=raw.indexOf("\n")+1;
  const header=csvFields(raw.slice(0,start).trim());
  assert(header.length===47 && new Set(header).size===47);
  const columns=["uniqueid","entity","organizationcode","objectcode","fiscalyear","date","paymentchecknumber",
    "vendorid","vendorname","invoiceid","description","entrytype","invoicestatus","actual","employee"].map(h=>header.indexOf(h));
  assert(!columns.includes(-1));
  const entries:Entry[]=[];
  const seen=new Set<string>();
  while(start<raw.length) {
    const end=raw.indexOf("\n",start);
    const line=raw.slice(start,end<0?undefined:end).replace(/\r$/,"");
    start=end<0?raw.length:end+1;
    const fields=csvFields(line);
    assert.equal(fields.length,header.length,"Checkbook column count");
    const [key,entity,org,object,year,date,check,vendorId,name,invoice,description,kind,status,amount,employee]=columns.map(i=>fields[i]);
    assert(key && !seen.has(key) && entity==="City" && employee==="false","Repeated line or unexpected population");
    seen.add(key);
    assert(/^\d+$/.test(vendorId) && /^\d+$/.test(check) && /^\d{4}$/.test(year) && /^\d{4}-\d\d-\d\dT00:00:00\.000$/.test(date));
    assert(/^-?\d+\.\d\d$/.test(amount) && ["Paid","Void","Approved"].includes(status));
    const cents=Number(amount.replace(".",""));
    assert(Number.isSafeInteger(cents) && (cents<0 ? kind==="C" : kind==="D"),"Signed ledger amount");
    const day=date.slice(0,10);
    assert.equal(new Date(day+"T00:00:00Z").toISOString().slice(0,10),day);
    entries.push({key,fy:Number(year),day,check,vendor:vendorId.padStart(6,"0"),name,invoice,org,object,description,status,cents});
  }
  assert.equal(entries.length,168347);
  return entries;
}

type Pair = {check:Check;state:string;lineCount:number;ledgerCents:number|null;earlierYears:boolean};
export function reconcile(checks: Check[], entries: Entry[]) {
  // Never group all of the non-check postings under a synthetic check #0.
  const groups=Map.groupBy(entries.filter(e=>e.check!=="0"),e=>e.check);
  const audited=new Map<string,Pair>();
  for(const c of checks) {
    assert(c.id!=="0" && !audited.has(c.id));
    const g=groups.get(c.id);
    const ledgerCents=g?sum(g,e=>e.cents):null;
    const state=c.type==="VOID"?"void":!g?"absent":g.some(e=>e.vendor!==c.vendor)?"vendor":
      g.some(e=>e.status!=="Paid")?"status":ledgerCents!==c.amountCents?"amount":"matched";
    audited.set(c.id,{check:c,state,ledgerCents,lineCount:g?.length??0,earlierYears:g?.some(e=>e.fy<2025)??false});
  }
  const summarize=(items:Pair[])=>{
    const matched=items.filter(v=>v.state==="matched");
    const differences=items.filter(v=>["vendor","status","amount"].includes(v.state));
    return {total:items.length,matched:matched.length,matchedCents:sum(matched,v=>v.check.amountCents),
      earlierYears:matched.filter(v=>v.earlierYears).length,matchedLines:sum(matched,v=>v.lineCount),clearedCents:sum(matched.filter(v=>v.check.cleared),v=>v.check.amountCents),
      absent:items.filter(v=>v.state==="absent").length,voids:items.filter(v=>v.state==="void").length,
      differences:differences.length,amountIssues:differences.filter(v=>v.state==="amount").length,
      differentRegisterCents:sum(differences,v=>v.check.amountCents),
      differentLedgerCents:sum(differences,v=>v.ledgerCents!)};
  };
  const results=[...audited.values()];
  return {groups,audited,summary:summarize(results),
    periods:[...Map.groupBy(results,v=>v.check.reportDay)].map(([day,items])=>({day,...summarize(items)}))};
}
