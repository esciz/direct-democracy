import { createHash } from "node:crypto";
import grants from "@/data/seed/carson-grant-review.json";
import records from "@/data/seed/nevada-records-dec-2026.json";
import type { Ledger } from "./nevada-records";
import { paymentSeries } from "./register-series";

export type RegisterCheck = { vendorCode:string; check:string; issued:string; cleared:string|null;
  wholeCheckCents:number; registerPage:number; sha256:string };

const vendors = new Map([...records.payments.map(r=>[r.vendor,r.supplier] as const),
  ...grants.checks.map(r=>[r.vendor,r.name] as const)]);
const allocated = new Set([...records.payments.flatMap(r=>r.evidence.map(i=>i.doc)), ...grants.checks.map(r=>r.check)]);
const hash = (a:unknown)=>createHash("sha256").update(JSON.stringify(a)).digest("hex");
const date = (d:string)=>typeof d==="string" && /^20\d\d-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;

// Compare only whole payments. These rows are already included in the city's
// post-ledger series. Do not pass them to an award, grant, or project total.
export function laterVendorEvidence(ledger?:{status:string;register?:Ledger["register"];data?:{latest?:string;rowsSha256?:string;sha256?:string}|null}) {
  const rows = ledger?.register?.vendorChecks;
  const series = ledger?.data?.latest && paymentSeries(ledger.register,ledger.data.latest);
  const ledgerHash=ledger?.data?.rowsSha256 ?? ledger?.data?.sha256;
  if (!ledgerHash || !/^[0-9a-f]{64}$/.test(ledgerHash) || ledger?.register?.vendorLedgerHash!==ledgerHash) return null;
  if (!series || !Array.isArray(rows) || rows.length>series.afterLedger.count) return null;
  const checks: (RegisterCheck & {vendor:string;sourceUrl:string})[] = [];
  let prior=0;
  const buckets = new Map<string,{count:number;cents:number}>();
  for (const row of rows) {
    if (!row || Object.keys(row).sort().join()!=="check,cleared,issued,registerPage,sha256,vendorCode,wholeCheckCents") return null;
    const {vendorCode,check,issued,cleared,wholeCheckCents,registerPage,sha256}=row;
    const p=series.periods.find(item=>item.sha256===sha256);
    const vendor=vendors.get(vendorCode);
    if (!p || !vendor || typeof check!=="string" || !/^[1-9]\d{0,14}$/.test(check) ||
        allocated.has(check) || Number(check)<=prior || !date(issued) || issued<=series.ledgerThrough ||
        issued<p.start || issued>p.end || (cleared!==null && (!date(cleared)||cleared<issued||cleared>p.generated)) ||
        !Number.isSafeInteger(wholeCheckCents) || wholeCheckCents<=0 ||
        !Number.isInteger(registerPage) || registerPage<1 || registerPage>=p.page) return null;
    prior=Number(check);
    const status=cleared?"cleared":"outstanding", key=sha256+status;
    const b=buckets.get(key)??{count:0,cents:0};
    b.count++; b.cents+=wholeCheckCents;
    if (b.count>p.afterLedger[status==="cleared"?"clearedCount":"outstandingCount"] ||
        b.cents>p.afterLedger[status==="cleared"?"clearedCents":"outstandingCents"]) return null;
    buckets.set(key,b);
    checks.push({vendorCode,vendor,check,issued,cleared,wholeCheckCents,registerPage,sha256,sourceUrl:p.sourceUrl});
  }
  // Pin the first review, even as later registers are appended. Once the
  // ledger advances, the worker repeats the exclusion against every ledger ID.
  if (series.ledgerThrough==="2026-09-18" && series.through>="2026-12-04" &&
      hash(checks.filter(c=>c.issued<="2026-12-04").map(c=>[c.check,c.vendorCode,c.issued,c.cleared,c.wholeCheckCents,c.registerPage,c.sha256]))
        !== "14aab7e108af67e72e64d0afb2ce91e5a9c9c59d1873dd4317dcbf4dcf179ea3") return null;
  const totals=(subset:typeof checks)=>({count:subset.length,cents:subset.reduce((n,c)=>n+c.wholeCheckCents,0)});
  const summary={ledgerThrough:series.ledgerThrough,through:series.through,checkedAt:series.checkedAt,
    held:series.held || ledger?.status!=="verified",vendors:new Set(checks.map(r=>r.vendorCode)).size,
    all:totals(checks),cleared:totals(checks.filter(c=>c.cleared)),issued:totals(checks.filter(c=>!c.cleared))};
  return {summary:{...summary,digest:hash([summary,checks])},checks};
}
