import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LedgerChecks, ledgerIndex, earlierOpenChecks } from "../app/records/ledger-checks";
import { CheckEvidence, PaymentSummary } from "../app/records/city-payments";
import { laterVendorEvidence } from "../lib/financials/carson-vendors";
import { reconcileCity, type CityEvidence } from "../lib/financials/carson-reconciliation";
import { records, type Ledger, type Runtime } from "../lib/financials/nevada-records";
import grants from "../data/seed/carson-grant-review.json";
import targets from "./research/payment_targets.json";

// Test the release gate even on checkouts without generated runtime files.
const prior = new Map<string,Array<{id:string}>>();
for (const p of records.payments) for (const line of p.evidence) {
  const list=prior.get(line.doc) ?? [];
  list.push({id:line.invoice});
  prior.set(line.doc,list);
}
for (const g of grants.checks) prior.set(g.check,g.invoices.map(i=>({id:i.invoice})));
const rowsSha256=targets.baselineRowsSha256;
const sha256="1".repeat(64);
const city = {
  status:"verified", register:{status:"verified", vendorLedgerHash:rowsSha256, data:null},
  reconciliation:{status:"verified", attemptedAt:"", data:null},
  data:{checkedAt:"2026-12-20T23:57:11Z", rowsSha256, sha256, rows:168347, latest:"2026-09-18", added:{}, grantLinks:{}}
} as Ledger;
const evidence = {
  ledgerRowsSha256:rowsSha256, ledgerSha256:sha256, ledgerThrough:city.data!.latest,
  sequence:{}, held:false, reviewNeeded:false,
  checks:Array.from(prior,([check,invoices])=>({check,invoices}))
} as CityEvidence;
const index=ledgerIndex(city,evidence);
assert.ok(index);
assert.deepEqual([index.vendors.length,index.count,index.invoiceCount,index.cents,index.clearedCount,index.clearedCents],
  [10,233,418,493426333,174,361296125]);
const checks=new Set(index.vendors.flatMap(v=>v.rows.map(c=>c.check)));
assert.equal(checks.size,233);
assert.equal(targets.checks.filter(r=>r.cohort==="tracked").length,37);
for (const c of targets.checks) assert.equal(checks.has(c.check),c.cohort==="historical");
for (const check of prior.keys()) assert.ok(!checks.has(check));
for (const status of ["held","replayed"] as const) assert.equal(ledgerIndex({...city,status},evidence),null);
assert.equal(ledgerIndex({...city,register:undefined},evidence),null);
assert.equal(ledgerIndex({...city,data:{...city.data!,rowsSha256:"2".repeat(64)}},evidence),null);
assert.equal(ledgerIndex(city,{...evidence,reviewNeeded:true}),null);
const conflict=structuredClone(evidence);
conflict.checks[0].check="903115440";
assert.equal(ledgerIndex(city,conflict),null);
for (const patch of [{page:2},{document:"../other"},{invoices:{}},{check:"911119037"},
    {invoices:{"1940210305":446051,"1940210310":6861699,"1940210325":217350}}]) {
  const modified=structuredClone(targets) as unknown as NonNullable<Parameters<typeof ledgerIndex>[2]>;
  Object.assign(modified.checks[0],patch);
  assert.equal(ledgerIndex(city,evidence,modified),null);
}
// The six checks absent on/before the cutoff are distinct from the post-cutoff series.
const earlier=earlierOpenChecks(city,evidence);
assert.deepEqual(earlier.map(c=>c.check),["911113232","911119444","911119449","911119489","911119568","911119592"]);
assert.equal(earlier.reduce((n,r)=>n+r.wholeCheckCents,0),8593455);
assert.equal(earlier.filter(c=>c.cleared).length,5);
assert.deepEqual(earlierOpenChecks({...city,status:"held"},evidence),[]);
assert.deepEqual(earlierOpenChecks({...city,data:{...city.data!,latest:"2026-09-19"}},evidence),[]);
assert.deepEqual(earlierOpenChecks(city,{...evidence,reviewNeeded:true}),[]);
const overlap=structuredClone(city);
overlap.register!.vendorChecks=[earlier[0]];
assert.deepEqual(earlierOpenChecks(overlap,evidence),[]);
const booked=structuredClone(city);
booked.data!.added.project=[{doc:earlier[0].check,cents:600000,day:"2026-01-16",fingerprint:sha256}];
assert.deepEqual(earlierOpenChecks(booked,evidence),[]);
for (const patch of [{page:2},{issued:"2026-01-17"},{cents:1},{vendor:"000356"},{invoices:{"1234567890":600000}}]) {
  const modified=structuredClone(targets) as unknown as NonNullable<Parameters<typeof earlierOpenChecks>[2]>;
  Object.assign(modified.checks.find(r=>r.check===earlier[0].check)!,patch);
  assert.deepEqual(earlierOpenChecks(city,evidence,modified),[]);
}

const render = (vendor?:string) => renderToStaticMarkup(createElement(LedgerChecks,{city,evidence,vendor}));
assert.ok(render("903124542").includes("/3590956/Ratify_the_Bills_Backup_Final.pdf#page=2"));
const summary=render();
assert.match(summary,/data-ledger-index="233"/);
assert.ok(!summary.includes("data-ledger-check=") && summary.length<12000);
assert.ok(!render("911119444").includes("data-ledger-check="));
assert.ok(!render("constructor").includes("data-ledger-check="));
assert.match(render("1940210310"),/data-ledger-check="903115440"/);
const detail=render("903115440");
assert.ok(detail.includes("/records/request?topic=carson-payments&amp;check=903115440"));
assert.match(detail,/2846071\/Ratify_the_Bills_Backup\.pdf#page=3/);
assert.ok(detail.includes("1940210305") && detail.includes("1940210310") && detail.includes("1940210325"));
assert.equal((render("001131").match(/data-ledger-check=/g)??[]).length,64);
for (const number of ["911117404","911117461"]) {
  assert.match(render(number),/Postdated 2026-07-03/);
  assert.doesNotMatch(render(number),/Issued 2026-07-03/);
}
if (process.argv.includes("--stdin")) {
  const runtime=JSON.parse(readFileSync(0,"utf8")) as Runtime;
  const actual=runtime.carson;
  const comparison=reconcileCity(actual.reconciliation,actual.data);
  assert.ok(comparison);
  assert.deepEqual(ledgerIndex(actual,comparison),index);
  assert.deepEqual(earlierOpenChecks(actual,comparison),earlier);
  const later=laterVendorEvidence(actual);
  assert.ok(later && !later.summary.held);
  const page=renderToStaticMarkup(createElement(PaymentSummary,{runtime,vendor:"911119444"}));
  const open=[...earlier,...later.checks];
  assert.equal(new Set(open.map(c=>c.check)).size,open.length);
  assert.equal(page.match(/data-open-check=/g)?.length,open.length);
  assert.equal(page.match(/data-later-check=/g)?.length,later.checks.length);
  assert.ok(page.includes('data-later-digest="'+later.summary.digest+'"'));
  assert.ok(page.includes('href="#open-check-911119444"'));
  assert.ok(page.includes('href="/records/supply?topic=carson-payments&amp;ref=Solenis%20purchase%20order"'));
  assert.ok(page.includes('ref=Tyler%20service%20dates%20CI100-00252376'));
  assert.ok(page.includes('d8717640209d8d4f524d0381505f5b080.pdf#page=1') && page.includes('061626.pdf#page=22'));
  for (const row of open) {
    assert.ok(!prior.has(row.check) && !checks.has(row.check));
    assert.ok(page.includes('data-open-check="'+row.check+'"'));
    assert.ok(page.includes('href="'+row.sourceUrl+'#page='+row.registerPage+'"'));
    assert.ok(page.includes('href="/records/supply?topic=carson-payments&amp;ref=Check%20'+row.check+'"'));
  }
  for (const range of comparison.sequence!.ranges) {
    const ref="Checks "+(Number(range.before.number)+1)+"–"+(Number(range.after.number)-1);
    assert.ok(page.includes("ref="+encodeURIComponent(ref)+'"'));
  }
  for (const item of comparison.checks) {
    const block=renderToStaticMarkup(createElement(CheckEvidence,{item}));
    assert.equal(block.includes("ref=Check%20"+item.check+'"'),item.status!=="cleared");
  }
  if (later.summary.through==="2026-12-04") {
    assert.match(page,/37 checks need invoice details · \$999,169\.97/);
    assert.match(page,/27 marked cleared · \$912,687\.51/);
    assert.match(page,/31 checks totaling \$913,235\.42/);
  }
  const held=structuredClone(runtime);
  held.carson.register!.status="held";
  const stale=renderToStaticMarkup(createElement(PaymentSummary,{runtime:held}));
  assert.equal(stale.match(/data-open-check=/g)?.length,later.checks.length);
  assert.ok(stale.includes("Showing an earlier register comparison") && !stale.includes('data-open-check="911119444"'));
  const missing=structuredClone(runtime);
  const data=missing.carson.reconciliation!.data!;
  data.purchaseOrder=null;
  data.supplierInvoice=null;
  data.reviewNeeded=true;
  data.unavailableSources.push("purchase-order","supplier-invoice");
  const partial=renderToStaticMarkup(createElement(PaymentSummary,{runtime:missing}));
  assert.ok(!partial.includes("Tyler service dates") && !partial.includes("Service dates differ"));
  assert.ok(partial.includes('href="'+data.priceLetter!.sourceUrl+'"'));
  console.log("Verified "+open.length+" separate open checks, register pages and contextual review links.");
}
console.log("City ledger history verified across 233 checks and 418 invoice IDs.");
