import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { archivedDirectReports, collectDirectFilings, previousDirectProfiles } from "../lib/financials/collect-direct-filings";
import { directFilingAudit, directFreshnessFailures, districtMatchesOffice, sosReportKey, validDirectReport, validSosReportUrl, type DirectProfile } from "../lib/financials/direct-filings";
import { parseDirectFiling } from "../lib/financials/direct-filing-parser";
import { legislativeDirectory } from "../lib/financials/legislative-filings";
import { releaseArtifactAllowed, workerArtifactAllowed } from "../lib/dataops/artifact-policy";

const url = "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/ViewCCEReport.aspx?syn=ExampleID%3D%3D";
const canonical = url.replaceAll("%3D", "%253d");
const stamp = "2026-10-17T14:00:00.000Z";
const later = "2026-10-19T14:00:00.000Z";
const at = (value: string) => () => new Date(value);
const profile = (): DirectProfile => ({
  entityId: "one", entityType: "candidate", jurisdiction: "Nevada", office: "State Assembly, District 23",
  electionYear: 2026, name: "Test Candidate", campaignFinance: { snapshot: null, officialReports: [],
    officialReportLeads: [{ sourceUrl: url, directoryUrl: legislativeDirectory, directoryRetrievedAt: null,
      listedFiledOn: "2026-10-15", listedReport: "Report 3", status: "needs_official_review" }] },
});

const rows = [250,0,0,0,0,0,5,255,0,0,0,0].map((amount,i) => {
  const label = i === 7 ? "Total Amount of All Contributions (Add Lines 1 through 7)"
    : i === 11 ? "Total Amount of All Expenses (Add Lines 9 through 11)" : "Subtotal";
  return (i === 8 ? "<tr><td>EXPENSES SUMMARY</td></tr>" : "") +
    '<tr><td>' + (i+1) + '. ' + label + '</td><td>&nbsp;</td><td>$ ' + amount + '.00</td><td>$1,999.00</td></tr>';
}).join("");

const html = '<html><title>2026 Contributions &amp; Expenses Report #3 - Secretary of State of Nevada</title>' +
  '<input type="hidden" value="do-not-save" /><tr><td>FILED</td></tr><tr><td>Oct <b>15</b> 2026</td></tr>' +
  '<td id="ctl04_mobjReportSummary_tdCandidateNameCell">Test Candidate</td>' +
  '<td id="ctl04_mobjReportSummary_tdOfficeCell">State Assembly, District 23</td>' +
  '<td id="ctl04_mobjReportSummary_tdDistrictCell">&nbsp;</td>' +
  '<input id="ctl04_mobjReportSummary_chkCANDIDATE" checked="checked" />' +
  '<input id="ctl04_mobjReportSummary_chkAMENDED" />' +
  '<tr><td><input type="checkbox" disabled checked id="chk1455"/></td><td><a href="' + canonical + '">' +
  'Report #3 - Due October 15, 2026</a><br />Period: Jul 01, 2026 - Sep 30, 2026</td></tr>' +
  '<tr><td>CONTRIBUTIONS SUMMARY</td><td>This Period</td><td>Cumulative From Beginning</td></tr>' +
  rows + '<tr id="ctl04_mobjReportSummary_trAffirmationsAndSignature"><td>private@example.org</td></tr></html>';
const raw = Buffer.from(html);
const parse = (text: string) => parseDirectFiling(Buffer.from(text), url, { retrievedAt: stamp });

export async function testDirectFilings(folder: string) {
  for (const [office, district] of [
    ["State Assembly, District 18", "AD 18"], ["State Assembly, District 20", "Assembly District 20"],
    ["State Assembly, District 27", "AD27"], ["State Senate, District 16", "NV State Senate District 16"],
    ["State Senate, District 16", "NV State Senator District 16"], ["Washoe County Commissioner, District 3", "Washoe Commissioner 3"],
  ]) {
    assert.equal(districtMatchesOffice(office, district), true);
    assert.equal(districtMatchesOffice(office, district + " 2"), false);
    assert.equal(districtMatchesOffice(office, district + "0"), false);
  }
  assert.equal(districtMatchesOffice("State Assembly, District 16", "NV State Senator District 16"), false);
  const actual = parse(html);
  assert.ok(actual);
  assert.equal(actual.sha256, createHash("sha256").update(raw).digest("hex"));
  assert.equal(actual.raisedCents, 25500);
  assert.equal(actual.spentCents, 0);
  assert.equal(actual.filedOn, "2026-10-15");
  assert.equal(actual.periodEnd, "2026-09-30");
  assert.equal(actual.retrievedAt, stamp);
  assert.equal(sosReportKey(url), sosReportKey(canonical));
  for (const foreign of [url.replace("nvsos.gov", "nvsos.gov.example.org"), url + "&other=1", url + "#link", url.replace("ExampleID", "test%26external")])
    assert.equal(validSosReportUrl(foreign), false);
  for (const malformed of [
    html.replace("ExampleID", "DifferentID"), html.replace("Sep 30", "Sep 29"),
    html.replace("Oct <b>15", "Feb <b>31"), html.replace("Report #3 - Due", "Report #2 - Due"),
    html.replace("chkCANDIDATE", "chkLEGALDEFENSE"), html.replace("chkAMENDED", "chkMISSING"),
    html.replace("This Period", "Cumulative"), html.replace("$ 255.00", ""), html.replace("$ 5.00", "$ 4.99"),
    html.replace("DistrictCell\">&nbsp;", "DistrictCell\">District 22"),
    html.replace("State Assembly, District 23", "Office Not Specified"),
  ]) assert.equal(parse(malformed), null);
  assert.ok(validDirectReport(actual, profile()));
  for (const patch of [{ name: "Test C. Candidate" }, { office: "Nevada Assembly District 2" },
    { jurisdiction: "Utah" }, { electionYear: 2028 }]) assert.equal(validDirectReport(actual, { ...profile(), ...patch }), false);
  assert.equal(validDirectReport({ ...actual, email: "private" }, profile()), false);

  const relative = "data/raw/nevada-financials/nv-sos-verified.json";
  assert.equal(workerArtifactAllowed(relative), true);
  assert.equal(releaseArtifactAllowed(relative), false);
  const root = path.join(folder, "official");
  const official = { ...profile(), entityType: "official", entityId: "two", office: "Nevada Assembly District 23" };
  const candidate = profile();
  const ok = async () => ({ status: 200, bytes: raw });
  const good = await collectDirectFilings([official, candidate], { root, allowNetwork: true, now: at(stamp), read: ok });
  assert.equal(good.eligible, 1);
  assert.equal(good.verified, 1);
  assert.deepEqual(candidate.campaignFinance.directReports, [actual]);
  assert.deepEqual(official.campaignFinance.directReports, []);
  assert.deepEqual(directFilingAudit([candidate, official], good), []);
  assert.deepEqual(directFreshnessFailures(good), []);
  assert.doesNotMatch(await readFile(path.join(root, relative), "utf8"), /private@|do-not-save|<html>|\$1,999/);
  assert.ok(directFilingAudit([candidate], { ...good, verified: 2 }).length);
  const restarted = profile();
  restarted.campaignFinance.officialReportLeads = [];
  const denied = await collectDirectFilings([restarted], {
    root, allowNetwork: true, now: at(later), read: async () => ({ status: 200, bytes: Buffer.from("<iframe>_Incapsula_Resource</iframe>") }),
  });
  assert.equal(denied.blocked, true);
  assert.equal(denied.retained, 1);
  assert.equal(restarted.campaignFinance.directReports![0].retrievedAt, stamp);
  assert.deepEqual(directFilingAudit([restarted], denied), []);
  assert.equal(directFreshnessFailures(denied).length, 1);
  let reads = 0;
  const cooldown = await collectDirectFilings([profile()], { root, allowNetwork: true, now: at(later), read: async () => { reads++; return ok(); } });
  assert.equal(reads, 0);
  assert.equal(cooldown.blocked, true);
  assert.equal(cooldown.retained, 1);
  const changed = profile();
  const conflict = await collectDirectFilings([changed], { root, allowNetwork: true, now: at("2026-10-21T16:20:00.000Z"),
    read: async () => ({ status: 200, bytes: Buffer.from(html.replace("$ 5.00", "$ 6.00").replace("$ 255.00", "$ 256.00")) }) });
  assert.equal(conflict.needsReview, 1);
  assert.equal(conflict.verified, 0);
  assert.equal(changed.campaignFinance.directReports![0].raisedCents, 25500);
  assert.equal(changed.campaignFinance.directReports![0].status, "review");
  assert.deepEqual(directFilingAudit([changed], conflict), []);

  const observations = path.join(folder, "observations");
  await mkdir(path.join(observations, "data/seed"), { recursive: true });
  await writeFile(path.join(observations, "data/seed/nevada-sos-observations-2026.json"), JSON.stringify({ reports: [{
    sourceUrl: canonical, candidate: actual.candidate, office: actual.office, filedOn: actual.filedOn,
    quarter: 3, amended: false, linesCents: Array(12).fill(0),
  }] }));
  const discrepant = profile();
  const hold = await collectDirectFilings([discrepant], {
    root: observations, allowNetwork: true, now: at(stamp), read: ok,
  });
  assert.equal(hold.verified, 0);
  assert.equal(hold.pendingReview[0].reason, "changed_totals");
  assert.deepEqual(discrepant.campaignFinance.directReports, []);
  const persisted = await collectDirectFilings([profile()], { root: observations, allowNetwork: false, now: at(later) });
  assert.equal(persisted.pendingReview[0].reason, "changed_totals");
  assert.equal(directFreshnessFailures(persisted).length, 1);

  const many = profile();
  many.campaignFinance.officialReportLeads = Array.from({ length: 40 }, (_, i) =>
    ({ ...profile().campaignFinance.officialReportLeads![0], sourceUrl: url.replace("ExampleID", "ExampleID" + i) }));
  const stop = await collectDirectFilings([many], { root: path.join(folder, "denied"), allowNetwork: true,
    now: at(stamp), read: async () => ({ status: 403, bytes: Buffer.alloc(0) }) });
  assert.equal(stop.attempted, 1);
  assert.equal(stop.deferred, 39);
  assert.equal(stop.blocked, true);
  const bounded = await collectDirectFilings([many], { root: path.join(folder,"bounded"), allowNetwork: true,
    now: at(stamp), read: async () => ({ status: 404, bytes: Buffer.alloc(0) }) });
  assert.equal(bounded.attempted, 12);
  assert.equal(bounded.deferred, 28);
  const again = await collectDirectFilings([many], { root: path.join(folder,"bounded"), allowNetwork: true,
    now: at(stamp), read: ok });
  assert.equal(again.attempted, 0, "A repeated run respects the same daily request limit");

  const generated = path.join(root, "data/generated");
  await mkdir(generated, { recursive: true });
  const prior = JSON.stringify({ records: [candidate] });
  await writeFile(path.join(generated, "nevada-financial-coverage.json"), prior);
  await writeFile(path.join(generated, "nevada-financial-coverage-audit.json"),
    JSON.stringify({ strictPassed: true, coverageSha256: createHash("sha256").update(prior).digest("hex") }));
  assert.equal((await previousDirectProfiles(root)).length, 1);
  await writeFile(path.join(generated, "nevada-financial-coverage.json"), prior + " ");
  assert.deepEqual(await previousDirectProfiles(root), []);

  // A checkout may intentionally omit the worker originals. Verify the
  // checked-in case whenever its raw file and extraction manifest are present.
  const reports = await archivedDirectReports(process.cwd(), new Set([2026]));
  for (const r of reports) {
    assert.equal(r.status, "archived");
    assert.equal(r.retrievedAt, null);
    if (r.sha256.startsWith("9fd052ec55d0")) {
      assert.equal(r.office, "Attorney General");
      assert.equal(r.raisedCents, 15420491);
      assert.equal(r.amended, true);
    }
  }
  assert.equal(reports.some(r => r.sha256.startsWith("3b1ff157daea")), false, "Legal defense is not a candidate filing");
}
