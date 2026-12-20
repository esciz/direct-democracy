import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { archivedDirectReports, collectDirectFilings, previousDirectProfiles, readInBrowser } from "../lib/financials/collect-direct-filings";
import cumulative from "../data/seed/nevada-sos-cumulative-2026.json";
import archiveSeed from "../data/seed/nevada-sos-archived-2026.json";
import standaloneSeed from "../data/seed/nevada-sos-standalone-2026.json";
import { directFilingAudit, directFreshnessFailures, districtMatchesOffice, standaloneProfiles, standaloneOwner, sosReportKey, validDirectReport, validSosReportUrl, type DirectProfile } from "../lib/financials/direct-filings";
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
  await testDirectCadence(folder);
  await testStandaloneFilings(folder);
  await testStandaloneArchives(folder);
  if (process.env.NV_SOS_OFFLINE_BROWSER_TEST === "1") await testOfflineBrowser();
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
    html.replace("href=", "title="), html.replace("ExampleID", "DifferentID"), html.replace("Sep 30", "Sep 29"),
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

async function testStandaloneArchives(folder: string) {
  const root = path.join(folder, "state-archives");
  const profiles: DirectProfile[] = archiveSeed.reports.map((entry, i) => ({
    ...profile(), entityId: "archive-" + i, office: entry.office,
    name: entry.office === "Governor" ? entry.candidate : "Andy Matthews",
    campaignFinance: { snapshot: null },
  }));
  const first = archiveSeed.reports[0];
  profiles.push({ ...structuredClone(profiles[0]), entityId: "duplicate" });
  const owners = standaloneProfiles();
  for (const item of archiveSeed.reports) {
    const owner = owners.find(p => p.entityId === standaloneOwner(item.sourceUrl))!;
    const archive = { ...owner.forms[0], sourceKind: "nevada_sos", sha256: item.sha256, status: "archived",
      retrievedAt: null, extractedAt: item.extractedAt };
    assert.ok(validDirectReport(archive, owner));
    assert.ok(profiles.every(p => !validDirectReport(archive, p)));
    for (const patch of [{ candidate: "Alias" }, { sourceUrl: url }, { sha256: "1".repeat(64) },
      { extractedAt: stamp }, { raisedCents: archive.raisedCents + 1 }, { filedOn: "2026-04-13" },
      { amended: !archive.amended }, { status: "verified" }, { retrievedAt: later }])
      assert.ok(!validDirectReport({ ...archive, ...patch }, owner));
  }
  const seed = path.join(root, "data/seed/nevada-sos-archived-2026.json");
  await mkdir(path.dirname(seed), { recursive: true });
  await writeFile(seed, JSON.stringify(archiveSeed));
  const replay = () => collectDirectFilings(profiles, { root, allowNetwork: false });
  const missing = await replay();
  assert.equal(missing.archived, 0, "A seed alone never creates a report");
  assert.equal(missing.eligible, 0);
  assert.equal(missing.needsReview, 2);

  // Use the original local HTML when available, preserving the null download
  // date. Mock all online reads with these same bytes in an isolated worker.
  const relative = "data/generated/nv-sos-extracted-documents.json";
  type Entry = { sha256: string; cached_path: string; source_url: string };
  const manifest: Entry[] = JSON.parse(await readFile(relative, "utf8").catch(() => "[]"));
  const entries = manifest.filter(e => archiveSeed.reports.some(r => r.sha256 === e.sha256));
  if (entries.length !== archiveSeed.reports.length) return;
  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    assert.match(entry.cached_path, /^data\/raw\/nv-sos\/html\/[a-z0-9.-]+\.html$/i);
    const bytes = await readFile(entry.cached_path).catch(() => null);
    if (!bytes) return;
    files.set(entry.source_url, bytes);
    const file = path.join(root, entry.cached_path);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  const index = path.join(root, relative);
  await mkdir(path.dirname(index), { recursive: true });
  await writeFile(index, JSON.stringify(entries));
  const before = await replay();
  assert.equal(before.archived, 2);
  assert.equal(before.needsReview, 0);
  assert.deepEqual(directFilingAudit(profiles, before), []);
  assert.ok(before.standalone?.every(r => r.status === "archived" && r.retrievedAt === null));
  assert.ok(profiles.every(p => p.campaignFinance.directReports?.length === 0));
  await writeFile(index, JSON.stringify([...entries, entries[0]]));
  const duplicate = await replay();
  assert.equal(duplicate.archived, 1);
  assert.equal(duplicate.needsReview, 1, "Competing archive entries require review");
  assert.equal(directFreshnessFailures(duplicate).length, 1);

  // A second form with a different canonical ID and the same header must
  // quarantine both links, even when the second form also looks valid.
  const prior = entries[0];
  const other = { ...prior, source_url: canonical, cached_path: "data/raw/nv-sos/html/other.html" };
  const alternate = Buffer.from(files.get(prior.source_url)!.toString()
    .replaceAll(prior.source_url.split("syn=")[1], other.source_url.split("syn=")[1]));
  other.sha256 = createHash("sha256").update(alternate).digest("hex");
  await writeFile(path.join(root, other.cached_path), alternate);
  await writeFile(index, JSON.stringify([...entries, other]));
  const competing = await replay();
  assert.equal(competing.archived, 1);
  assert.equal(competing.needsReview, 2);
  assert.ok(competing.standalone?.every(r => r.sourceUrl !== prior.source_url && r.sourceUrl !== other.source_url));
  assert.deepEqual(directFilingAudit(profiles, competing), []);
  await writeFile(index, JSON.stringify(entries));

  const live = await collectDirectFilings(profiles, {
    root, allowNetwork: true, now: at(stamp), read: async link => ({ status: 200, bytes: files.get(link)! }),
  });
  assert.equal(live.verified, 2);
  assert.equal(live.archived, 0);
  assert.deepEqual(directFilingAudit(profiles, live), []);
  assert.ok(live.standalone?.every(r => r.retrievedAt === stamp && r.extractedAt === null));
  assert.ok(profiles.every(p => p.campaignFinance.directReports?.length === 0));
  const changed = await collectDirectFilings(profiles, {
    root, allowNetwork: true, now: at(later), read: async link => {
      const bytes = files.get(link)!;
      return { status: 200, bytes: link === first.sourceUrl
        ? Buffer.from(bytes.toString().replace(first.candidate, "Other Person")) : bytes };
    },
  });
  assert.equal(changed.verified, 1);
  assert.equal(changed.needsReview, 1);
  assert.equal(changed.standalone?.find(r => r.sourceUrl === first.sourceUrl)?.status, "review");
  assert.deepEqual(directFilingAudit(profiles, changed), []);
  assert.equal((await replay()).needsReview, 1);
  await unlink(path.join(root, entries[0].cached_path));
  const revoked = await replay();
  assert.equal(revoked.eligible, 1, "Missing original must not be replaced by a stale archive");
}

async function testDirectCadence(folder: string) {
  const root = path.join(folder, "cooldown");
  let requests = 0;
  const observe = async (when: string) => collectDirectFilings([profile()], {
    root, now: at(when), allowNetwork: true, read: async () => {
      requests++;
      // Unknown template with HTTP 200 and no recognized vendor challenge.
      return { status: 200, bytes: Buffer.from("<html><title>One moment</title></html>") };
    },
  });
  const first = await observe("2026-12-20T17:57:46.000Z");
  assert.equal(first.blocked, true);
  assert.equal(first.blockedUntil, "2026-12-21T16:57:46.000Z");
  assert.equal(first.attempts[0].reason, "unexpected_document");
  const raw = JSON.stringify({ records: [profile()], directFilingChecks: first });
  const dir = path.join(root, "data/generated");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "nevada-financial-coverage.json"), raw);
  await writeFile(path.join(dir, "nevada-financial-coverage-audit.json"),
    JSON.stringify({ strictPassed: true, freshnessPassed: false, coverageSha256: createHash("sha256").update(raw).digest("hex") }));
  // Recovery from a byte-audited release alone must preserve the deadline.
  await unlink(path.join(root, "data/raw/nevada-financials/nv-sos-verified.json"));
  for (const when of ["2026-12-21T06:17:00.000Z", "2026-12-21T16:57:45.999Z"]) {
    const waiting = await observe(when);
    assert.equal(waiting.blockedUntil, first.blockedUntil);
    assert.equal(waiting.attempted, 0);
  }
  assert.equal(requests, 1);
  const next = await observe("2026-12-22T06:17:00.000Z");
  assert.equal(next.attempted, 1, "The skipped run must not move the next permitted attempt");
  assert.equal(requests, 2);
  assert.equal(next.blockedUntil, "2026-12-23T05:17:00.000Z");
  const sameDay = await observe("2026-12-22T09:30:00.000Z");
  assert.equal(sameDay.blockedUntil, next.blockedUntil, "An older release cannot weaken a newer checkpoint");
  assert.equal(requests, 2);

  const dailyRoot = path.join(folder, "daily");
  const row = profile();
  const links = Array.from({ length: 25 }, (_, i) => ({ ...profile().campaignFinance.officialReportLeads![0],
    sourceUrl: url.replace("ExampleID", "ExampleID" + i) }));
  const batch = (date: string) => collectDirectFilings([row], { root: dailyRoot, now: at(date), allowNetwork: true,
    read: async () => ({ status: 404, bytes: Buffer.alloc(0) }) });
  row.campaignFinance.officialReportLeads = links;
  const run = await batch("2026-10-18T00:17:00.000Z");
  assert.equal(run.attempted, 12);
  row.campaignFinance.officialReportLeads = [];
  await batch("2026-10-18T01:17:00.000Z");
  row.campaignFinance.officialReportLeads = links;
  assert.equal((await batch("2026-10-18T06:17:00.000Z")).attempted, 0, "An index outage cannot refund today's budget");
  const afterMidnight = await batch("2026-10-18T07:17:00.000Z");
  assert.equal(afterMidnight.attempted, 12);
  assert.equal(new Set([...run.attempts, ...afterMidnight.attempts].map(r => r.sourceUrl)).size, 24);
}

// Reconstruct the official HTML layout from already reviewed summary cells.
// The live site is never contacted, and fixture digests never leave this test.
async function testStandaloneFilings(folder: string) {
  const root = path.join(folder, "separate");
  const forms = standaloneProfiles().filter(p => p.office.includes("District"));
  assert.equal(forms.flatMap(p => p.forms).length, standaloneSeed.reports.length);
  const targets = forms.map((owner, i) => ({
    ...profile(), name: "Other directory name " + i, office: owner.office, entityId: "directory-" + i,
    campaignFinance: { snapshot: null, directReports: [], officialReportLeads: owner.forms.map(form => ({
      ...profile().campaignFinance.officialReportLeads![0], sourceUrl: form.sourceUrl.replaceAll("%25", "%"),
    })) },
  }));
  const noLinks = [profile()];
  noLinks[0].campaignFinance.officialReportLeads = [];
  const offline = { root, allowNetwork: false };
  assert.equal((await collectDirectFilings(noLinks, offline)).eligible, 0);
  await mkdir(path.join(root, "data/seed"), { recursive: true });
  await writeFile(path.join(root, "data/seed/nevada-sos-standalone-2026.json"), JSON.stringify(standaloneSeed));
  assert.equal((await collectDirectFilings([], offline)).eligible, 0);
  const lookup = new Map(standaloneSeed.reports.map(entry => [sosReportKey(entry.sourceUrl), entry]));
  const responses = async (link: string) => {
    const r = lookup.get(sosReportKey(link))!;
    const quarter = ["Jan 01, 2026 - Mar 31, 2026", "Apr 01, 2026 - Jun 30, 2026", "Jul 01, 2026 - Sep 30, 2026"][r.quarter - 1];
    const [,month, date] = r.filedOn.split("-");
    const name = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(month)-1];
    let line = 0, total = 0;
    const sums = cumulative.reports.find(c => sosReportKey(c.sourceUrl) === sosReportKey(link))!;
    const body = html.replace("Test Candidate", r.candidate).replace("State Assembly, District 23", r.office)
      .replace("Oct <b>15</b> 2026", name + " <b>" + date + "</b> 2026")
      .replace(canonical, r.sourceUrl).replaceAll("Report #3", "Report #" + r.quarter)
      .replace("Jul 01, 2026 - Sep 30, 2026", quarter)
      .replace(/\$ \d+\.00/g, () => "$ " + (r.linesCents[line++] / 100).toFixed(2))
      .replace(/\$1,999\.00/g, value => {
        total++;
        return total === 8 || total === 12
          ? "$ " + ((total === 8 ? sums.raisedCents : sums.spentCents) / 100).toFixed(2) : value;
      });
    return { status: 200, bytes: Buffer.from(body) };
  };
  const first = await collectDirectFilings(targets, { root, allowNetwork: true, read: responses, now: at(stamp) });
  assert.equal(first.eligible, lookup.size);
  assert.equal(first.verified, 12);
  assert.deepEqual(directFilingAudit(targets, first), []);
  const second = await collectDirectFilings(targets, { root, allowNetwork: true, read: responses, now: at(later) });
  assert.equal(second.standalone?.length, lookup.size);
  assert.equal(second.verified + second.retained, lookup.size);
  assert.ok(second.standalone!.every(r => standaloneOwner(r.sourceUrl)));
  assert.ok(targets.every(row => row.campaignFinance.directReports.length === 0));
  assert.deepEqual(directFilingAudit(targets, second), []);
  const r = second.standalone![0];
  for (const patch of [{ candidate: "Other directory name" }, { raisedCents: r.raisedCents + 1 }, { office: "Attorney General" },
    { filedOn: "2026-10-14" === r.filedOn ? "2026-10-13" : "2026-10-14" }, { sourceUrl: url }]) {
    const changed = structuredClone(second);
    Object.assign(changed.standalone![0], patch);
    assert.ok(directFilingAudit(targets, changed).length);
  }
  const misplaced = { ...profile(), name: r.candidate, office: r.office };
  misplaced.campaignFinance.directReports = [r];
  assert.ok(directFilingAudit([misplaced], { ...second, standalone: second.standalone!.slice(1) }).length);
  const stopped = await collectDirectFilings(targets, { root, allowNetwork: true,
    now: at("2026-10-22T13:01:01.000Z"), read: async () => ({ status: 403, bytes: Buffer.alloc(0) }) });
  assert.equal(stopped.attempted, 1);
  assert.equal(stopped.retained, lookup.size);
  assert.deepEqual(directFilingAudit(targets, stopped), []);
}

// Optional integration test for workers with the Playwright Chromium binary.
// Network is disabled at the browser level. Only fixture bytes are returned.
async function testOfflineBrowser() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const response = await readInBrowser({
      async newContext(options) {
        const context = await browser.newContext({ ...options, offline: true });
        context.on("page", page => {
          void page.route("**/*", route => route.request().url() === url
            ? route.fulfill({ contentType: "text/html", status: 200, body: raw })
            : route.abort());
        });
        return context;
      },
    }, url, 10_000);
    assert.equal(response.status, 200);
    assert.deepEqual(response.bytes, raw);
    assert.equal(parseDirectFiling(response.bytes, url, { retrievedAt: stamp })?.raisedCents, 25500);
  } finally { await browser.close(); }
}
