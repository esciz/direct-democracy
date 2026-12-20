import assert from "node:assert/strict";
import { testDirectFilings } from "./test-direct-filings";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { finiteMoney, sourceDate, fetchFinancialBuffer, fetchFinancialCache, type FinancialSourceAttempt } from "../lib/financials/source-cache";
import { officialQuarterlyReports, officialReportCounts } from "../lib/financials/official-reports";
import { isFederalOffice, supportsNevadaAggregate } from "../lib/financials/authority";
import { legislativeLeads, parseLegislativeIndex } from "../lib/financials/legislative-filings";
import crosswalk from "../data/seed/nevada-records-coverage.json";
import review from "../data/seed/nevada-records-dec-2026.json";
import { buildCoverage, fecSnapshot, financialCycleYears, parseTransparencyPage, transparencyIdentityMatches, validateFecResponse } from "./collect-nevada-financials";
import { financeFreshnessFailures, financialSourceFreshness } from "../lib/financials/source-freshness";

async function main() {
const folder = await mkdtemp(path.join(tmpdir(), "dd-finance-test-"));
const server = createServer((request, response) => {
  if (request.url === "/slow") { response.writeHead(200); response.write("partial"); return; }
  if (request.url === "/large") { response.writeHead(200); response.end("x".repeat(1024)); return; }
  response.end('{"results":[]}');
});
// A restricted runner may disallow listening on loopback. In that case, use
// local response streams so every assertion still runs.
await new Promise<void>((resolve, reject) => {
  server.once("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPERM" || error.code === "EACCES") resolve();
    else reject(error);
  });
  server.listen(0, "127.0.0.1", resolve);
});
const address = server.address();
const baseUrl = address && typeof address !== "string" ? `http://127.0.0.1:${address.port}` : "https://fixture.invalid";
const fetchImpl: typeof fetch | undefined = address ? undefined : async (url, init) => {
  if (String(url).endsWith("/slow")) return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("partial"));
      init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
    },
  }));
  return new Response(String(url).endsWith("/large") ? "x".repeat(1024) : '{"results":[]}');
};
try {
  for (const value of [null, undefined, "", " ", false, true, [], {}, "not-money"]) assert.equal(finiteMoney(value), null);
  assert.equal(finiteMoney(0), 0);
  assert.equal(finiteMoney("123.45"), 123.45);
  assert.equal(sourceDate("2026-06-30T00:00:00Z"), "2026-06-30");
  assert.equal(sourceDate("2026"), null);
  assert.equal(transparencyIdentityMatches("Zach Conine", "Zachary Conine", "https://www.transparencyusa.org/nv/candidate/zachary-conine", { "Zach Conine": "zachary-conine" }), true);
  assert.equal(transparencyIdentityMatches('Angela "Angie" Gianoli', "Angie Gianoli", "https://www.transparencyusa.org/nv/candidate/angie-gianoli", {}), true);
  assert.equal(transparencyIdentityMatches("Zach Conine", "Unrelated Candidate", "https://www.transparencyusa.org/nv/candidate/zachary-conine", { "Zach Conine": "zachary-conine" }), false);
  const fec = { candidate_id: "H0NV00000", name: "TEST, CANDIDATE", office: "H", office_full: "House", state: "NV", district: "1", cycle: 2026, receipts: null, disbursements: 0 };
  assert.equal(financialCycleYears(new Date("2027-01-01T07:59:59Z")).current, 2026);
  const next = financialCycleYears(new Date("2027-01-01T08:00:00Z"));
  assert.equal(next.current, 2028);
  assert.deepEqual(next.history, [2018, 2020, 2022, 2024, 2026, 2028]);
  assert.deepEqual([...next.refresh], [2020, 2022, 2024, 2026, 2028]);
  const page = Buffer.from(JSON.stringify({ results: [fec] }));
  validateFecResponse(page, 2026);
  assert.throws(() => validateFecResponse(page, 2028), /Invalid FEC/);
  assert.equal(fecSnapshot(fec), null, "Missing money must never create zero campaign totals");
  assert.equal(fecSnapshot({ ...fec, receipts: 0 })?.totalRaised, 0, "Explicit reported zero remains valid");
  assert.equal(sourceDate("2026-02-31"), null);
  assert.equal(fecSnapshot({ ...fec, receipts: 10 })?.reportingPeriod, "2026 FEC cycle");
  assert.equal(fecSnapshot({ ...fec, receipts: 10, coverage_start_date: "2026-02-01", coverage_end_date: "2026-01-31" }), null);
  assert.throws(() => validateFecResponse(Buffer.from(JSON.stringify({ results: [{ ...fec, state: "UT" }] })), 2026));
  assert.equal(isFederalOffice("President of the University of Nevada, Reno"), false);
  assert.equal(supportsNevadaAggregate("President of the University of Nevada, Reno"), false);
  assert.equal(supportsNevadaAggregate("U.S. Representative for Nevada District 2"), false);
  assert.equal(supportsNevadaAggregate("State Senate, District 2"), true);

  const profiles = crosswalk.profiles.map(p => ({ entityType: "candidate", entityId: p.id,
    name: p.ballotName, office: p.office, jurisdiction: "Washoe County, Nevada", electionYear: 2026 }));
  const profile = profiles.find(p => p.name === "Duncan, Wes")!;
  const forms = officialQuarterlyReports(profile);
  assert.equal(forms.length, 3);
  assert.ok(forms.every(r => r.office === "District Attorney, Washoe County" && r.periodStart.startsWith("2026-")));
  assert.equal(forms[1].amended, true);
  assert.equal(forms[1].raisedCents, 6563900);
  assert.equal(forms[1].filedOn, "2026-10-09");
  assert.equal(forms[2].periodEnd, "2026-09-30");
  assert.equal(forms[2].refundIncludedCents, 1504245);
  for (const patch of [{ entityType: "official" }, { electionYear: 2028 }, { office: "City Attorney" },
    { jurisdiction: "Sparks" }, { name: "Duncan, Wes Jr." }, { entityId: "other" }])
    assert.deepEqual(officialQuarterlyReports({ ...profile, ...patch }), []);
  const report = review.reports.find(r => r.url === forms[1].sourceUrl)!;
  for (const patch of [{ raised: -1 }, { raised: 5.3 }, { office: "Office Not Specified" },
    { filed: "2/31/2026" }, { url: "https://example.org/" }])
    assert.deepEqual(officialQuarterlyReports(profile, [{ ...report, ...patch }]), []);
  assert.deepEqual(officialQuarterlyReports(profile, [report, { ...report, url: report.url + "b" }]), []);
  const isolated = profiles.map(row => ({ campaignFinance: { snapshot: null, officialReports: officialQuarterlyReports(row) } }));
  assert.ok(officialReportCounts(isolated).officialReportCount >= 47);
  assert.ok(isolated.some(row => row.campaignFinance.officialReports.some(form => form.raisedCents === 0)));

  const indexHtml = 'Nevada Legislature · 2026 general election · Secretary of State C&amp;E filings' +
    '<details class="car"><span class="nm">Test Candidate</span><span class="meta">Test · Assembly District 23</span>' +
    '$100,000 rounded, unverified amount <a class="chip" href="https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=Example%3D">Report 3<small>filed 10/15/2026</small></a></details>';
  const index = parseLegislativeIndex(indexHtml, null);
  const assembly = { name: "Test Candidate", office: "Nevada Assembly District 23", jurisdiction: "Nevada", electionYear: 2026 };
  const leads = legislativeLeads(index, assembly);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].status, "needs_official_review");
  assert.equal(leads[0].directoryRetrievedAt, null);
  assert.doesNotMatch(JSON.stringify(leads), /100,000|raised|cash|spent/i);
  for (const patch of [{ name: "Test C. Candidate" }, { electionYear: 2028 }, { jurisdiction: "Reno" },
    { office: "Nevada Assembly District 2" }, { office: "Nevada Senate District 23" }])
    assert.deepEqual(legislativeLeads(index, { ...assembly, ...patch }), []);
  for (const html of [indexHtml + indexHtml, indexHtml.replace("nvsos.gov", "nvsos.gov.example.org"),
    indexHtml.replace("Example", "Example&x=1"), indexHtml.replace("10/15/2026", "2/31/2026"),
    indexHtml.replace("10/15/2026", "3/01/2026"), indexHtml.replace("</details>", "") + indexHtml, "<title>Challenge</title>"])
    assert.deepEqual(legislativeLeads(parseLegislativeIndex(html, null), assembly), []);

  const html = '<title>Test Candidate - Nevada Candidate - Transparency USA</title><span class="user-display-stat-counter">$1,234</span><span class="user-display-stat-title">Contributions</span><span class="user-display-stat-counter">$500</span><span class="user-display-stat-title">Expenditures</span>';
  const snapshot = parseTransparencyPage(html, "https://www.transparencyusa.org/nv/candidate/test", 2026, "2026-09-06T00:00:00Z");
  const catalog = JSON.parse(await readFile(path.join("data", "seed", "nevada-financial-source-catalog.json"), "utf8"));
  const entity = { ...assembly, entityType: "candidate" as const, id: "fixture", ballotName: null, jurisdictionId: "nv",
    district: "District 23", electionTitle: "General", status: "candidate" };
  const federal = { ...entity, office: "Representative in Congress, District 1" };
  const base = "https://www.transparencyusa.org/nv/candidate/test";
  const matches = new Map([["candidate:fixture", { url: base, confidence: 1 }]]);
  const stateTotals = new Map([[base + "|2026", snapshot!]]);
  const projected = buildCoverage([federal], catalog, new Map(), matches, stateTotals, [])[0].campaignFinance;
  assert.equal(projected.snapshot, null);
  assert.equal(projected.aggregateSourceUrl, null);
  assert.deepEqual(projected.cycleHistory, []);
  const federalTotals = new Map([[2026, [{ ...fec, receipts: 390 }]]]);
  assert.equal(buildCoverage([federal], catalog, federalTotals, matches, stateTotals, [])[0].campaignFinance.snapshot?.totalRaised, 390);
  const leadOnly = buildCoverage([entity], catalog, new Map(), matches, new Map(), [], index)[0].campaignFinance;
  assert.equal(leadOnly.snapshot, null);
  assert.equal(leadOnly.status, "source_matched_pending_extraction");
  assert.deepEqual(leadOnly.officialReports, []);
  assert.deepEqual(leadOnly.officialReportLeads, leads);
  assert.equal(buildCoverage([entity], catalog, federalTotals, matches, stateTotals, [])[0].campaignFinance.snapshot?.sourceKind, "transparency_usa");
  assert.equal(snapshot?.totalRaised, 1234);
  assert.equal(snapshot?.coverageEnd, null, "Retrieval date cannot become a reporting cutoff");
  const unknownDate = parseTransparencyPage(html, "https://www.transparencyusa.org/nv/candidate/test", 2026, null);
  assert.equal(unknownDate?.checkedAt, null);
  assert.match(unknownDate!.reportingPeriod, /retrieval date unknown/);
  assert.equal(financeFreshnessFailures({ attempted: 10, cachedAfterError: 9, unavailable: 0 }).length, 1);
  assert.equal(financeFreshnessFailures({ attempted: 10, cachedAfterError: 0, unavailable: 0 }).length, 0);
  assert.equal(financeFreshnessFailures(undefined).length, 1);
  assert.equal(financialSourceFreshness({ attempts: {} }, "https://example.org/"), null);
  assert.equal(parseTransparencyPage(html.replace("$1,234", ""), "https://www.transparencyusa.org/nv/candidate/test", 2026, "2026-09-06T00:00:00Z"), null);
  await assert.rejects(fetchFinancialBuffer(`${baseUrl}/slow`, { timeoutMs: 80, fetchImpl }), /abort|timed out/i);
  await assert.rejects(fetchFinancialBuffer(`${baseUrl}/large`, { maxBytes: 10, fetchImpl }), /byte limit/);

  const file = path.join(folder, "cache.json");
  const attempts: FinancialSourceAttempt[] = [];
  const validate = (body: Buffer) => { if (!Array.isArray(JSON.parse(body.toString()).results)) throw new Error("Invalid response"); };
  const first = await fetchFinancialCache(`${baseUrl}/good?api_key=never-log-this`, file, true, { attempts, validate, fetchImpl });
  assert.equal(first?.status, "fetched");
  assert.ok(!JSON.stringify(attempts).includes("never-log-this"));
  const failingFetch = async () => new Response("<html>Access denied</html>");
  const cached = await fetchFinancialCache(`${baseUrl}/good?api_key=never-log-this`, file, true, { attempts, validate, fetchImpl: failingFetch });
  assert.equal(cached?.status, "cached_after_error");
  assert.equal(cached?.fetchedAt, first?.fetchedAt);
  assert.equal(await readFile(file, "utf8"), '{"results":[]}');
  assert.equal(cached?.timestampBasis, "retrieval_metadata");
  await utimes(file, new Date(), new Date());
  const restored = await fetchFinancialCache(`${baseUrl}/good?api_key=never-log-this`, file, false, { validate });
  assert.equal(restored?.fetchedAt, first?.fetchedAt, "Restore time must not replace verified retrieval metadata");
  const missing = await fetchFinancialCache(`${baseUrl}/missing`, path.join(folder, "absent"), false, { attempts, validate });
  assert.equal(missing, null);
  assert.equal(attempts.at(-1)?.status, "unavailable");
  for (const status of [403, 429]) {
    const deniedOrigins = new Set<string>();
    const checks: FinancialSourceAttempt[] = [];
    let requests = 0;
    const deny = async () => { requests++; return new Response("no", { status }); };
    const options = { attempts: checks, deniedOrigins, validate, fetchImpl: deny };
    await fetchFinancialCache(baseUrl + "/sitemap", path.join(folder, "sitemap"), true, options);
    const saved = await fetchFinancialCache(baseUrl + "/good", file, true, options);
    assert.equal(saved?.status, "deferred");
    assert.equal(saved?.attemptedAt, null);
    assert.ok(saved?.deferredAt);
    assert.equal(saved?.fetchedAt, first?.fetchedAt);
    await fetchFinancialCache(baseUrl + "/new", path.join(folder, "new"), true, options);
    assert.equal(checks.at(-1)?.status, "unavailable");
    assert.ok(checks.at(-1)?.deferredAt);
    assert.equal(requests, 1, "No new requests to a blocked provider during the run");
    assert.equal(financeFreshnessFailures({ attempted: 1, deferred: 2 }).length, 1);
    assert.match(financialSourceFreshness({ attempts: checks }, baseUrl + "/good")?.note ?? "", /not rechecked/);
    const independent = await fetchFinancialCache("https://another.example/a", path.join(folder, "other"), true,
      { ...options, fetchImpl: async () => new Response('{"results":[]}') });
    assert.equal(independent?.status, "fetched");
    assert.equal((await fetchFinancialCache(baseUrl + "/good", path.join(folder,"retry"), true, { attempts: checks, validate, fetchImpl }))?.status, "fetched");
  }
  const legacy = path.join(folder, "legacy.json");
  await writeFile(legacy, '{"results":[]}');
  await utimes(legacy, new Date("2025-01-01T00:00:00Z"), new Date("2025-01-01T00:00:00Z"));
  const legacyResult = await fetchFinancialCache(`${baseUrl}/legacy`, legacy, false, { validate });
  assert.equal(legacyResult?.fetchedAt, null);
  assert.equal(legacyResult?.timestampBasis, null);
  await utimes(legacy, new Date(), new Date());
  assert.equal((await fetchFinancialCache(`${baseUrl}/legacy`, legacy, false, { validate }))?.fetchedAt, null, "Restored legacy bytes do not become freshly sourced");
  await writeFile(file, '{"results":[{"changed":true}]}');
  assert.equal((await fetchFinancialCache(`${baseUrl}/good`, file, false, { validate }))?.fetchedAt, null, "Mismatched content cannot reuse retrieval metadata");
  await testDirectFilings(folder);
  console.log("Finance source tests passed for FEC isolation, reviewed state reports, discovery-only links, missing amounts, reporting periods, bounded retrieval, retained caches and source dates.");
} finally {
  if (server.listening) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  await rm(folder, { recursive: true, force: true });
}

}
main().catch(error => { console.error(error); process.exitCode = 1; });
