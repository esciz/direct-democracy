import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LedgerChecks, ledgerIndex } from "../app/records/ledger-checks";
import { reconcileCity, type CityEvidence } from "../lib/financials/carson-reconciliation";
import { records, type Ledger } from "../lib/financials/nevada-records";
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
const render = (vendor?:string) => renderToStaticMarkup(createElement(LedgerChecks,{city,evidence,vendor}));
assert.ok(render("903124542").includes("/3590956/Ratify_the_Bills_Backup_Final.pdf#page=2"));
const summary=render();
assert.match(summary,/data-ledger-index="233"/);
assert.ok(!summary.includes("data-ledger-check=") && summary.length<12000);
assert.ok(!render("911119444").includes("data-ledger-check="));
assert.ok(!render("constructor").includes("data-ledger-check="));
assert.match(render("1940210310"),/data-ledger-check="903115440"/);
const detail=render("903115440");
assert.match(detail,/2846071\/Ratify_the_Bills_Backup\.pdf#page=3/);
assert.ok(detail.includes("1940210305") && detail.includes("1940210310") && detail.includes("1940210325"));
assert.equal((render("001131").match(/data-ledger-check=/g)??[]).length,64);
for (const number of ["911117404","911117461"]) {
  assert.match(render(number),/Postdated 2026-07-03/);
  assert.doesNotMatch(render(number),/Issued 2026-07-03/);
}
if (process.argv.includes("--stdin")) {
  const actual=JSON.parse(readFileSync(0,"utf8")).carson as Ledger;
  const comparison=reconcileCity(actual.reconciliation,actual.data);
  assert.ok(comparison);
  assert.deepEqual(ledgerIndex(actual,comparison),index);
}
console.log("City ledger history verified across 233 checks and 418 invoice IDs.");
