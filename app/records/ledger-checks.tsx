import Link from "next/link";
import { requestHref } from "@/lib/records/request-routes";
import { createHash } from "node:crypto";
import targets from "@/scripts/research/payment_targets.json";
import type { CityEvidence } from "@/lib/financials/carson-reconciliation";
import { checkbooks, money, sum, type Ledger } from "@/lib/financials/nevada-records";

type Check = {
  check: string; vendor: string; issued: string; cleared: string | null;
  cents: number; document: string; page: number; invoices: Record<string, number>; cohort: string;
};
type History = {
  ledger: string; baselineRowsSha256: string; checks: Check[]; vendors: Record<string,string>;
  registers: Record<string,{sha256:string; generated:string; sourceUrl:string}>;
};
// Pin the reviewed projection, including the PDF fingerprints, locators and
// invoice splits. New investigative leads cannot enter the public comparison.
const reviewedTargets=targets as unknown as History;
const reviewed = "375835f344b28786e945d0782c239b23766ec192a60e710791681f06564f80a3";
const rowsHash = "1da7ccc1402ac9c3aae05f0e75a8a1908b9359f958e5a01d194d57ed0186b470";
const validDay = (s:string) => /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0,10)===s;

export function ledgerIndex(city: Ledger | undefined, evidence: CityEvidence, source: History = reviewedTargets) {
  if (city?.status!=="verified" || city.register?.status!=="verified" || city.reconciliation?.status!=="verified" ||
      city.data?.rowsSha256!==rowsHash || city.data.rows!==168347 || city.data.latest!=="2026-09-18" ||
      city.register.vendorLedgerHash!==rowsHash || source.baselineRowsSha256!==rowsHash ||
      source.ledger!==checkbooks.carson || evidence.held || evidence.reviewNeeded || evidence.ledgerRowsSha256!==rowsHash ||
      evidence.ledgerSha256!==city.data.sha256 || evidence.ledgerThrough!==city.data.latest ||
      !evidence.sequence || evidence.checks.length!==61) return null;
  const occupied = new Set(evidence.checks.map(c=>c.check));
  const invoiceIds = new Set(evidence.checks.flatMap(c=>c.invoices.map(i=>i.id)));
  for (const row of Object.values(city.data.added).flat()) occupied.add(row.doc);
  for (const row of city.register.vendorChecks ?? []) occupied.add(row.check);

  const checks = source.checks.filter(c=>c.cohort==="historical");
  const proof = [];
  const groups = new Map<string,Check[]>();
  let invoiceCount=0;
  for (const c of checks) {
    const doc = source.registers[c.document], vendor = source.vendors[c.vendor];
    if (!doc || !vendor || !/^\d{7}$/.test(c.document) || !/^[a-f0-9]{64}$/.test(doc.sha256) ||
        !doc.sourceUrl?.startsWith("https://carsoncity.granicus.com/services/legistar/download/pdf/"+c.document+"/") ||
        !validDay(doc.generated) || !Number.isSafeInteger(c.page) || c.page<1 ||
        !/^\d{9}$/.test(c.check) || occupied.has(c.check) || !validDay(c.issued) || c.issued>city.data.latest ||
        (c.cleared!==null && (!validDay(c.cleared) || c.cleared<c.issued || c.cleared>doc.generated)) ||
        !Number.isSafeInteger(c.cents) || c.cents<=0 || !c.invoices) return null;
    occupied.add(c.check);
    const invoices = Object.entries(c.invoices).sort();
    let allocated=0;
    for (const [id, cents] of invoices) {
      if (!/^\d{10}$/.test(id) || invoiceIds.has(id) || !Number.isSafeInteger(cents) || cents<=0) return null;
      invoiceIds.add(id);
      allocated+=cents;
      invoiceCount++;
    }
    if (allocated!==c.cents) return null;
    proof.push([c.check,c.vendor,vendor,c.issued,c.cleared,c.cents,c.document,c.page,doc.sha256,doc.generated,doc.sourceUrl,invoices]);
    const bucket=groups.get(c.vendor) ?? [];
    bucket.push(c);
    groups.set(c.vendor,bucket);
  }
  if (createHash("sha256").update(JSON.stringify(proof)).digest("hex")!==reviewed) return null;
  const vendors = Array.from(groups,([code,rows])=>({
    code, name:source.vendors[code], cents:sum(rows), rows:rows.sort((a,b)=>b.issued.localeCompare(a.issued))
  })).sort((a,b)=>b.cents-a.cents);
  const cleared = checks.filter(c=>c.cleared);
  return {vendors, count:checks.length, cents:sum(checks), invoiceCount,
    clearedCount:cleared.length, clearedCents:sum(cleared)};
}

// These six checks predate or fall on the export cutoff, so the rolling
// post-ledger register series deliberately excludes them. The absence of
// invoice detail is a finding about this exact ledger snapshot only.
export function earlierOpenChecks(city: Ledger | undefined, evidence: CityEvidence, source: History = reviewedTargets) {
  if (!city?.data || !ledgerIndex(city,evidence,source)) return [];
  const occupied = new Set(evidence.checks.map(c=>c.check));
  for (const row of Object.values(city.data.added).flat()) occupied.add(row.doc);
  for (const row of city.register?.vendorChecks ?? []) occupied.add(row.check);
  for (const row of source.checks) if (row.cohort==="historical") occupied.add(row.check);
  const rows = source.checks.filter(c=>c.cohort==="tracked" && c.issued<=evidence.ledgerThrough);
  const proof = [];
  const result = [];
  for (const c of rows) {
    const doc=source.registers[c.document], vendor=source.vendors[c.vendor];
    if (!doc || !vendor || occupied.has(c.check) || !c.invoices || Object.keys(c.invoices).length) return [];
    occupied.add(c.check);
    proof.push([c.check,c.vendor,vendor,c.issued,c.cleared,c.cents,c.document,c.page,doc.sha256,doc.generated,doc.sourceUrl]);
    result.push({
      check:c.check, vendorCode:c.vendor, vendor, issued:c.issued, cleared:c.cleared,
      wholeCheckCents:c.cents, registerPage:c.page, sha256:doc.sha256, sourceUrl:doc.sourceUrl
    });
  }
  const digest = createHash("sha256").update(JSON.stringify(proof)).digest("hex");
  return digest==="78672f1148c9c70c0fe2148a81448349775bf1939207d09de7e17f8db968590b" ? result : [];
}

const link = "inline-flex min-h-10 items-center font-semibold text-[color:var(--dd-blue)] hover:underline";
const href = (code="") => "/records?section=payments"+(code ? "&vendor="+code : "")+"#ledger-checks";
function CheckRow({row, expanded}:{row:Check; expanded:boolean}) {
  const pdf = reviewedTargets.registers[row.document].sourceUrl+"#page="+row.page;
  const lines=Object.entries(row.invoices);
  const generated=reviewedTargets.registers[row.document].generated;
  return <li className="py-3" data-ledger-check={row.check}>
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      <a href={pdf} className={link} aria-label={"Check "+row.check+", city register page "+row.page}>Check {row.check} ↗</a>
      <strong className="tabular-nums">{money(row.cents)}</strong>
    </div>
    {row.issued>generated ?
      <p className="text-[color:var(--dd-amber)]">Postdated {row.issued} · Register prepared {generated}. Issue and clearance unconfirmed.</p> :
      <p>Issued {row.issued} · {row.cleared ? "Cleared "+row.cleared : "No clearing date shown"}</p>}
    <details open={expanded}>
      <summary className="cursor-pointer py-2 font-semibold text-[color:var(--dd-blue)]">
        {lines.length===1?"1 ledger invoice ID":lines.length+" ledger invoice IDs"}
      </summary>
      <ul>{lines.map(([id,cents])=><li key={id} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
        <span>Invoice {id}</span><span>{money(cents)}</span>
      </li>)}</ul>
      <Link className={link} prefetch={false} href={requestHref("carson-payments", row.check)}
        aria-label={"Request invoices for check "+row.check}>Request invoices →</Link>
    </details>
  </li>;
}

// Server-render the ten totals first. Only the selected vendor's rows or a
// single check are sent to the browser. Plain links work without JavaScript.
export function LedgerChecks({city,evidence,vendor,openCheck}:{city?:Ledger; evidence:CityEvidence; vendor?:string; openCheck?:string}) {
  const index=ledgerIndex(city,evidence);
  if (!index) return null;
  const key=vendor?.trim().slice(0,32) ?? "";
  const selected=index.vendors.find(v=>v.code===key || v.rows.some(c=>c.check===key || Object.hasOwn(c.invoices,key)));
  const single=selected && key!==selected.code;
  const matches=selected?.rows.filter(c=>!single || c.check===key || Object.hasOwn(c.invoices,key));
  return <details id="ledger-checks" open={!!key} className="dd-panel-muted scroll-mt-24 rounded-xl p-4" data-ledger-index={index.count}>
    <summary className="cursor-pointer font-semibold">{index.count} other checks matched to {index.invoiceCount} ledger invoice IDs</summary>
    <p className="mt-3">These whole checks total <strong>{money(index.cents)}</strong> across {index.vendors.length} vendors.
      The registers show clearing dates for {index.clearedCount} checks totaling {money(index.clearedCents)}.
      The other {index.count-index.clearedCount} have no clearing date listed.</p>
    <p className="mt-2">We matched the payee, check number and amount in both city records. These checks are separate from the {evidence.checks.length} reviewed above.
      We still need purchase documents to identify the contracts they paid.</p>
    <form action="/records#ledger-checks" className="mt-4 flex flex-wrap items-center gap-2">
      <input type="hidden" name="section" value="payments"/>
      <input className="dd-input h-11 min-w-0 flex-[1_1_10rem] rounded-xl px-3 text-base" name="vendor" inputMode="numeric" maxLength={10} aria-label="Find a check number or ledger invoice ID" placeholder="Check number or invoice ID" defaultValue={single?key:""}/>
      <button className="dd-button-primary min-h-11 rounded-xl px-4 font-semibold" type="submit">Find check</button>
    </form>
    {key && <a href={href()} className={link}>← All vendors</a>}
    {key && !selected && (key===openCheck ?
      <a href={"#open-check-"+key} className={link}>Check {key} still needs invoice details ↑</a> :
      <p>No match in these {index.count} checks. Try the project search below.</p>)}
    {selected && matches ? <>
      <h3 className="mt-2 font-semibold">{selected.name}</h3>
      <p>Vendor {selected.code} · {selected.rows.length===1?"1 check":selected.rows.length+" checks"} · {money(selected.cents)} total</p>
      {single && <a href={href(selected.code)} className={link}>See this vendor’s checks →</a>}
      <ul className="divide-y divide-[var(--dd-border)]">{matches.map(c=><CheckRow key={c.check} row={c} expanded={!!single}/>)}</ul>
    </> : <ul className="mt-3 divide-y divide-[var(--dd-border)]">
      {index.vendors.map(v=><li key={v.code}>
        <a className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-3 hover:underline" href={href(v.code)}>
          <span className="font-semibold text-[color:var(--dd-blue)]">{v.name} →</span>
          <span className="tabular-nums">{v.rows.length===1?"1 check":v.rows.length+" checks"} · {money(v.cents)}</span>
        </a>
      </li>)}
    </ul>}
    <a className={link} href={checkbooks.carson}>Download the city checkbook (CSV) ↗</a>
  </details>;
}
