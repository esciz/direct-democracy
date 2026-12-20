import "../../lib/env/load-local-env";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { buildStateEvidence } from "../../lib/financials/state-evidence";
import { laterVendorEvidence } from "../../lib/financials/carson-vendors";
import { reconcileCity } from "../../lib/financials/carson-reconciliation";
import { paymentSeries } from "../../lib/financials/register-series";
import { reviewedCases, timelineAreas, timelineDigest, timelineUrl } from "../../lib/financials/timelines";
import { readRuntime, runtimeDigest } from "../../lib/financials/nevada-records";

async function verify() {
  const origin = process.argv[2] ?? process.env.DIRECT_DEMOCRACY_PUBLIC_URL;
  if (!origin || !/^(https:\/\/|http:\/\/127\.0\.0\.1:\d+$)/.test(origin)) throw new Error("Missing site URL");
  const runtime = readRuntime();
  if (!runtime) throw new Error("Cannot verify a missing or obsolete Nevada records candidate");
  const response = await fetch(new URL("/records", origin), {
    cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  const digest = runtimeDigest(runtime);
  if (!response.ok || !(await response.text()).includes('data-records-digest="' + digest + '"')) {
    throw new Error("Served /records data differs from the validated release");
  }
  console.log("Verified /records digest", digest);
  const expected = buildStateEvidence(JSON.parse(readFileSync("data/generated/nevada-financial-coverage.json", "utf8")));
  const load = (path: string) => fetch(new URL(path, origin!), { cache: "no-store", signal: AbortSignal.timeout(30000) });
  const api = await load("/api/state-filings");
  if (!api.ok) throw new Error("State filing API unavailable");
  const projection = await api.json();
  if (!projection.release || !isDeepStrictEqual(projection.summary, expected.summary) ||
      !isDeepStrictEqual(projection.quarters, expected.quarters) ||
      !isDeepStrictEqual(projection.reports, expected.reports)) throw new Error("State filing summaries differ from release");
  const page = await load("/records/state-filings");
  const body = await page.text();
  if (!page.ok || !body.includes('data-state-digest="' + expected.summary.digest + '"') ||
      !body.includes('data-quarter-digest="' + expected.summary.cumulative.digest + '"') ||
      expected.reports.some(r => !body.includes('href="' + r.sourceUrl + '"'))) throw new Error("Missing state filing evidence");
  console.log("Verified", expected.reports.length, "state forms", expected.summary.digest);
  const series = paymentSeries(runtime.carson.register, runtime.carson.data?.latest ?? "");
  if (series && series.through > series.ledgerThrough) {
    const city = await load("/accountability?communityId=carson-city");
    const html = await city.text();
    if (!city.ok || !html.includes('data-records-digest="' + digest + '"') ||
        !html.includes('data-register-through="' + series.through + '"') ||
        !html.includes('data-register-count="' + series.afterLedger.count + '"') ||
        series.periods.some(p => !html.includes('href="' + p.sourceUrl + "#page=" + p.page + '"')))
      throw new Error("City register coverage differs from release");
    console.log("Verified", series.periods.length, "city registers through", series.through);
  }
  const cityEvidence = reconcileCity(runtime.carson.reconciliation,runtime.carson.data);
  if (cityEvidence) {
    const payments = await load("/api/carson-payments");
    const page = await load("/records?section=payments");
    const html = await page.text();
    const payload = payments.ok ? await payments.json() : null;
    const later = laterVendorEvidence(runtime.carson);
    if (!payload || !page.ok || !isDeepStrictEqual(payload.evidence,cityEvidence) ||
        !isDeepStrictEqual(later,payload.laterVendors) ||
        (later?.checks.length && (!html.includes('data-later-digest="' + later.summary.digest + '"') ||
          later.checks.some(c=>!html.includes('data-later-check="' + c.check + '"') ||
            !html.includes('href="' + c.sourceUrl + '#page=' + c.registerPage + '"')))) ||
        (cityEvidence.sequence && (!html.includes('data-register-gap="'+cityEvidence.sequence.references+'"') ||
          cityEvidence.sequence.ranges.some(r=>[r.before,r.after].some(e=>!html.includes('href="'+e.url+'#page='+e.page+'"'))))) ||
        (cityEvidence.priceLetter && !html.includes('href="'+cityEvidence.priceLetter.sourceUrl+'"')) ||
        !html.includes('data-invoice-digest="' + cityEvidence.summary.digest + '"') ||
        cityEvidence.checks.some(c=>!html.includes('data-city-check="' + c.check + '"') ||
          (c.sourceUrl && !html.includes('href="' + c.sourceUrl + '#page=' + c.page + '"'))))
      throw new Error("Published city payment evidence differs from release");
    console.log("Verified city invoice comparisons on",cityEvidence.checks.length,"checks");
  }
  for (const area of timelineAreas) {
    const cases = reviewedCases(area, runtime);
    const page = await fetch(new URL(timelineUrl(area), origin), {
      cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    const html = await page.text();
    if (!page.ok || !html.includes('data-records-digest="' + digest + '"') ||
        !html.includes('data-timeline-digest="' + timelineDigest(cases) + '"') ||
        (cases.length > 0 && !html.includes('data-case="' + cases[0].id + '"'))) {
      throw new Error("Served timeline differs from the validated release for " + area.id);
    }
    console.log("Verified", area.id, cases.length, "reviewed timelines");
  }
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
