import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import sequence from "@/data/seed/carson-register-sequence.json";
import grants from "@/data/seed/carson-grant-review.json";
import records from "@/data/seed/nevada-records-dec-2026.json";

export type CityCheck = {
  check:string; invoices:{id:string; cents:number}[]; cents:number; checkCents:number;
  contract:string|null; status:"cleared"|"issued"|"unconfirmed";
  issued:string|null; cleared:string|null; sourceUrl:string|null; page:number|null; sha256:string|null;
};
export type Reconciliation = {
  status:"verified"|"held"; attemptedAt:string; reason?:string;
  data:null | {
    checkedAt:string; ledgerThrough:string; ledgerSha256:string; ledgerRowsSha256:string;
    reviewNeeded:boolean; unavailableSources:string[]; grants:CityCheck[]; payments:CityCheck[];
    sequence?:typeof sequence|null;
    priceLetter?:{sourceUrl:string;sha256:string}|null;
    supplierInvoice:{id:string; check:string; lines:number; cents:number; po:null; sourceUrl:string; sha256:string}|null;
    purchaseOrder:{checks:string[]; approvedCents:number; staffCents:number; po:null; sourceUrl:string; sha256:string}|null;
  };
};

type Basis = { project:string; vendor:string; approval:string; approvalCents:number; basis:"contract"|"grant"|"minutes"|"invoice";
  contract:string|null; invoices:Map<string,number> };
const expected = new Map<string,Basis>();
function add(check:string, id:string, amount:number, basis:Omit<Basis,"invoices">) {
  const row = expected.get(check) ?? {...basis,invoices:new Map<string,number>()};
  if (row.project !== basis.project || row.vendor !== basis.vendor) throw new Error("ambiguous_reviewed_check");
  row.invoices.set(id,(row.invoices.get(id) ?? 0)+amount);
  expected.set(check,row);
}
for (const p of records.payments) for (const l of p.evidence) add(l.doc,l.invoice,l.cents,{
  project:p.project,vendor:p.supplier,approval:p.approval,approvalCents:p.limit,contract:p.contract || null,
  basis:p.contract ? "contract" : p.project.startsWith("Tyler") ? "invoice" : "minutes",
});
for (const g of grants.checks) for (const i of g.invoices) add(g.check,i.invoice,i.cents,{
  project:grants.resolution, vendor:g.name, approval:grants.documents.minutes.url+"#page="+grants.documents.minutes.page,
  approvalCents:g.annualCents, contract:null, basis:"grant",
});
const day = (v:unknown):v is string => typeof v === "string" && /^20\d\d-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const stamp = (v:string) => typeof v === "string" && day(v.slice(0,10)) && /^.{10}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(v) &&
  Number.isFinite(Date.parse(v));
const digest = (v:unknown):v is string => typeof v==="string" && /^[0-9a-f]{64}$/.test(v);
const positive = (n:number) => Number.isSafeInteger(n) && n>0;
const only = (obj:object, keys:string) => Object.keys(obj).sort().join(" ") === keys.split(" ").sort().join(" ");
const missing = /^(register-\d{7}|approval-\d{4}|grant-(minutes|staff|schedule|memo)|supplier-invoice|purchase-order|price-letter)$/;

function validCheck(c:CityCheck, basis:Basis, asOf:string) {
  if (!only(c,"check invoices cents checkCents contract status issued cleared sourceUrl page sha256") ||
      c.contract !== basis.contract || !positive(c.cents) || !positive(c.checkCents) || c.checkCents<c.cents ||
      !Array.isArray(c.invoices) || c.invoices.length !== basis.invoices.size ||
      !c.invoices.every(i=>i && only(i,"id cents") && basis.invoices.get(i.id) === i.cents) ||
      new Set(c.invoices.map(i=>i.id)).size !== basis.invoices.size ||
      c.invoices.reduce((n,i)=>n+i.cents,0) !== c.cents) return false;
  if (c.status==="unconfirmed") return [c.issued,c.cleared,c.page,c.sourceUrl,c.sha256].every(v=>v===null);
  if (!day(c.issued) || c.issued>asOf || !digest(c.sha256) || !c.page || !positive(c.page) || c.page>500 ||
      typeof c.sourceUrl!=="string" ||
      !/^https:\/\/carsoncity\.granicus\.com\/services\/legistar\/download\/pdf\/\d{7}\/Ratify_the_Bills_Backup\.pdf$/.test(c.sourceUrl)) return false;
  return (c.status==="issued" && c.cleared===null) ||
    (c.status==="cleared" && day(c.cleared) && c.issued<=c.cleared && c.cleared<=asOf);
}

// Check every reviewed distribution against its own project/check/invoice
// combination. A supplier can be paid for several projects on one check.
export function reconcileCity(proof:Reconciliation|undefined, ledger?:{
  latest?:string; sha256?:string; rowsSha256?:string;
}|null) {
  const data=proof?.data;
  if (!data || !ledger || !["verified","held"].includes(proof.status) || !stamp(data.checkedAt) ||
      !stamp(proof.attemptedAt) || Date.parse(proof.attemptedAt)<Date.parse(data.checkedAt) ||
      !day(data.ledgerThrough) || data.ledgerThrough!==ledger.latest || data.ledgerThrough>data.checkedAt.slice(0,10) ||
      !digest(data.ledgerSha256) || !digest(data.ledgerRowsSha256) ||
      data.ledgerRowsSha256!==ledger.rowsSha256 || (proof.status==="verified" && data.ledgerSha256!==ledger.sha256) ||
      typeof data.reviewNeeded!=="boolean" || !Array.isArray(data.unavailableSources) ||
      !data.unavailableSources.every(s=>typeof s==="string" && missing.test(s)) ||
      (data.unavailableSources.length && !data.reviewNeeded) ||
      !Array.isArray(data.payments) || !Array.isArray(data.grants)) return null;
  const unavailable = new Set(data.unavailableSources);
  if (data.sequence!==undefined && (!isDeepStrictEqual(data.sequence,sequence) && data.sequence!==null ||
      (data.sequence===null)!==data.unavailableSources.some(s=>s.startsWith("register-")))) return null;
  if (data.priceLetter!==undefined && ((data.priceLetter===null)!==unavailable.has("price-letter") ||
      (data.priceLetter!==null && !isDeepStrictEqual(data.priceLetter,{
        sourceUrl:"https://carsoncity.granicus.com/services/legistar/download/pdf/4260971/Solenis_2026_Carson_City_Pricing.pdf",
        sha256:"72072e49b5006317900f40d774e4933e2bf9aec1013e6dfc5c81a3889150c6af"})))) return null;
  const checks=[];
  const seen=new Set<string>(), sources=new Map<string,string>();
  for (const section of ["payments","grants"] as const) for (const c of data[section]) {
    const b = c && expected.get(c.check);
    if (!b || (section==="grants") !== (b.basis==="grant") || seen.has(c.check) || !validCheck(c,b,data.checkedAt.slice(0,10))) return null;
    if (c.sourceUrl && c.sha256) {
      if ((sources.has(c.sourceUrl) && sources.get(c.sourceUrl)!==c.sha256) ||
          unavailable.has("register-"+c.sourceUrl.split("/").at(-2))) return null;
      sources.set(c.sourceUrl,c.sha256);
    }
    seen.add(c.check);
    checks.push({...c,project:b.project,vendor:b.vendor,basis:b.basis,approval:b.approval,approvalCents:b.approvalCents});
  }
  if (seen.size!==expected.size) return null;
  const invoice=data.supplierInvoice, order=data.purchaseOrder;
  if ((invoice===null)!==unavailable.has("supplier-invoice") || (order===null)!==unavailable.has("purchase-order")) return null;
  if (invoice!==null && (!invoice || !only(invoice,"id check lines cents po sourceUrl sha256") ||
      invoice.id!=="CI100-00252376" || invoice.check!=="911115961" || invoice.lines!==31 || invoice.po!==null ||
      invoice.cents!==checks.find(c=>c.check===invoice.check)?.cents ||
      invoice.sourceUrl!=="https://carsoncity.granicus.com/services/legistar/download/pdf/4018620/Tyler_FY26_Invoice_CI100-00252376.pdf" ||
      invoice.sha256!=="5eb1ac4185a5e446658eb13d684c867ccd6cdc0378202a760f903085459c68db")) return null;
  const pair=checks.filter(c=>c.basis==="minutes");
  if (order!==null && (!order || !only(order,"checks approvedCents staffCents po sourceUrl sha256") ||
      !Array.isArray(order.checks) || order.checks.length!==2 || !pair.every(c=>order.checks.includes(c.check)) ||
      order.approvedCents!==pair[0].approvalCents || order.staffCents!==pair.reduce((sum,c)=>sum+c.cents,0) || order.po!==null ||
      order.sourceUrl!=="https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/8610a6ad3721b267dadd55870bbcab170.pdf" ||
      order.sha256!=="59b910019eb3a4df7ea3a3593b8c407a8e5a503b0b9106fe312c35ab7fed900a")) return null;
  checks.sort((a,b)=>Number(a.check)-Number(b.check));
  // Bind the complete check amounts too. The checked project shares above
  // would still balance if a payment to another project was altered.
  const whole = createHash("sha256").update(JSON.stringify(checks.map(c=>[c.check,c.checkCents]))).digest("hex");
  if (whole !== "94bc4135eb31c59879c9a77e44ed7cf6b5c5c14b9676605dc6ed1d78820727aa") return null;
  const totals = (rows:CityCheck[]) => ({ count:rows.length, cents:rows.reduce((s,c)=>s+c.cents,0) });
  const result = {
    checkedAt:data.checkedAt, ledgerThrough:data.ledgerThrough, ledgerSha256:data.ledgerSha256, ledgerRowsSha256:data.ledgerRowsSha256,
    held:proof.status==="held", reviewNeeded:data.reviewNeeded, unavailableSources:data.unavailableSources,
    checks, supplierInvoice:invoice, orderExplanation:order, sequence:data.sequence, priceLetter:data.priceLetter,
  };
  const summary = {
    checkedAt:data.checkedAt, held:result.held, reviewNeeded:result.reviewNeeded, unavailable:unavailable.size,
    ledgerReferencesWithoutRegister:data.sequence?.references ?? null,
    invoices:checks.reduce((n,c)=>n+c.invoices.length,0), registers:sources.size,
    reviewed:totals(checks), split:totals(checks.filter(c=>c.checkCents!==c.cents)),
    cleared:totals(checks.filter(c=>c.status==="cleared")), issued:totals(checks.filter(c=>c.status==="issued")),
    unconfirmed:totals(checks.filter(c=>c.status==="unconfirmed")),
    digest:createHash("sha256").update(JSON.stringify(result)).digest("hex"),
  };
  return {summary,...result};
}
export type CityEvidence = NonNullable<ReturnType<typeof reconcileCity>>;
