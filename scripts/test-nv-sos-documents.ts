import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { filingKind, parseFinanceFiling } from "../lib/nv-sos/filing";
import { candidateFormHeader } from "./nv-sos-candidate-identity";
import { buildCampaignFinanceDashboard, getFinanceSummaryForProfile, namesMatch } from "../lib/nv-sos/finance-dashboard";
import { classifySosResponse, fetchSosDocument } from "../lib/nv-sos/retrieval";
import { sha256, type NvSosCampaignFinanceRecord, type NvSosFetchLogEntry } from "../lib/nv-sos/pipeline";

const source = "https://www.nvsos.gov/archive/report.htm";
const report = `2028 Contributions & Expenses Report #2 (Amended)
Report #1 - Due April 15, 2028
Period: Jan 01, 2028 - Mar 31, 2028
Report #2 - Due July 15, 2028
Period: Apr 01, 2028 - Jun 30, 2028
CONTRIBUTIONS SUMMARY
This Period
Cumulative From Beginning of Report Period #1 Through End of This Reporting Period
1. Total Monetary Contributions Received in Excess of $100
$2,000.00 $3,000.00
8. Total Amount of All Contributions (Add Lines 1 through 7)
$ 2,123.45
$ 3,123.45
EXPENSES SUMMARY
9. Total Monetary Expenses Paid in Excess of $100
$0.00 $100.00
12. Total Amount of All Expenses (Add Lines 9 through 11)
$0.00 $250.00
13. Fund balance at the end of the reporting period
$1234.56
AFFIRMATION
Donor: Example Organization 04/21/2028 $200.00`;
const checkbox = '<input id="ctl04_mobjReportSummary_chkCANDIDATE" checked="checked" />';
const header = `<table id="ctl04_mobjReportSummary_tblHeader"><tr>
  <td id="ctl04_mobjReportSummary_tdCandidateNameCell">Example Candidate</td>
  <td id="ctl04_mobjReportSummary_tdOfficeCell">Attorney General</td>
  <td id="ctl04_mobjReportSummary_tdDistrictCell">&nbsp;</td>
</tr></table>`;
const defense = '<input id="ctl04_mobjReportSummary_chkLEGALDEFENSE" checked="checked" />';

async function main() {
  const parsed = parseFinanceFiling(report);
  assert.equal(parsed.heading?.report, "CE Report 2");
  assert.equal(parsed.heading?.amended, true);
  assert.equal(parsed.period, "Apr 01, 2028 - Jun 30, 2028");
  assert.equal(parsed.contributions, 2123.45);
  assert.equal(parsed.expenses, 0);
  assert.equal(parsed.cash, 1234.56);
  assert.deepEqual(parsed.contributors, [{ name: "Example Organization", date: "04/21/2028", amount: 200 }]);
  assert.equal(parsed.payees.length, 0);
  assert.equal(parseFinanceFiling(report.replace("$ 2,123.45", "")).contributions, null);
  assert.equal(parseFinanceFiling(report.replace("Total Amount of All Expenses", "Subtotal Expenses")).expenses, null);
  assert.equal(parseFinanceFiling("Total Contributions: $0.00").contributions, 0);
  assert.equal(parseFinanceFiling("Total Contributions: blank\nTotal Expenses: $56.00").contributions, null);
  assert.equal(filingKind(checkbox + defense), "legal_defense");
  assert.equal(filingKind(checkbox + defense.replace('checked="checked"', "")), "candidate");
  assert.equal(namesMatch("Example Candidate", "Example Candidate Jr."), false);
  assert.deepEqual(candidateFormHeader(checkbox + header), { candidate_name: "Example Candidate", office: "Attorney General" });
  assert.equal(candidateFormHeader(checkbox + header + header), null);
  assert.equal(candidateFormHeader(checkbox + header.replaceAll(" id=", " data-id=")), null);
  assert.equal(candidateFormHeader(checkbox + header.replace("Attorney General", "Office Not Specified")), null);
  assert.equal(candidateFormHeader(checkbox + "<script>" + header + "</script>"), null);
  assert.equal(candidateFormHeader(checkbox + defense + header), null);
  const district = header.replace("Attorney General", "Commissioner, District 1");
  assert.equal(candidateFormHeader(checkbox + district.replace("&nbsp;", "02")), null);
  assert.equal(candidateFormHeader(checkbox + district.replace("&nbsp;", "01"))?.office, "Commissioner, District 1");

  const pdfUrl = "https://www.nvsos.gov/a.pdf";
  assert.equal(classifySosResponse("application/pdf", Buffer.from("<html>sign in</html>"), 200, pdfUrl), "error_http");
  assert.equal(classifySosResponse("application/pdf", Buffer.from("%PDF-1.7\npartial"), 200, pdfUrl), "error_http");
  assert.equal(classifySosResponse(null, Buffer.from("%PDF-1.7\n...\n%%EOF\n"), 200, pdfUrl), "success_pdf");
  assert.equal(classifySosResponse(null, Buffer.from("<html>Access Denied</html>"), 200, pdfUrl), "blocked_access_denied");
  let calls = 0;
  await assert.rejects(fetchSosDocument(pdfUrl, null, null, async () => {
    calls++;
    return Response.redirect("https://unrelated.example/doc.pdf");
  }), /Unapproved/);
  assert.equal(calls, 1);
  await assert.rejects(fetchSosDocument(pdfUrl, null, null, async () => new Response("", { headers: { "content-length": "70000000" } })), /size_limit/);

  const root = mkdtempSync(path.join(tmpdir(), "dd-sos-fixture-"));
  const script = (name: string, env = process.env) => execFileSync(process.execPath, ["--import", createRequire(import.meta.url).resolve("tsx"), path.resolve(`scripts/nv-sos-${name}.ts`)], {
    cwd: root, env, encoding: "utf8", timeout: 20_000, stdio: "pipe",
  });
  const put = (file: string, data: unknown) => {
    const output = path.join(root, file);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, typeof data === "string" ? data : JSON.stringify(data));
  };
  const get = (name: string) => JSON.parse(readFileSync(path.join(root, `data/generated/nv-sos-${name}.json`), "utf8"));
  try {
    // ASP.NET state inputs can contain hundreds of kilobytes with no delimiters.
    const html = `<html><title>${report}</title><input value="${"a".repeat(120_000)}" />${checkbox}${header}<a href="filing.pdf?doc=7&amp;year=2028#page=2">Document</a><a href="https://example.org/foreign.pdf">CE Report</a></html>`;
    const entry = { source_id: "filing", source_url: source, source_type: "campaign_finance_report", cached_path: "data/raw/nv-sos/html/example.html", status: "success_html", sha256: sha256(html), fetched_at: "2028-07-01T00:00:00Z" };
    put(entry.cached_path, html);
    put("data/source-seeds/nv-sos-sources.json", [{ id: entry.source_id, source_url: source, candidate_name: "Example Candidate", office_name: "Commissioner", source_type: entry.source_type }]);
    put("data/generated/nv-sos-fetch-log.json", [entry]);
    script("discover-from-html");
    const discovered = get("discovered-sources");
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].source_url, "https://www.nvsos.gov/archive/filing.pdf?doc=7&year=2028");
    assert.equal(discovered[0].expected_content_type, "pdf");
    script("extract-documents");
    assert.match(script("reprocess-cache"), /Reprocessed/);
    assert.match(script("reprocess-cache"), /already up to date/);
    const [record] = get("campaign-finance-records") as NvSosCampaignFinanceRecord[];
    assert.equal(record.total_contributions, 2123.45);
    const structured = get("structured-documents")[0];
    assert.equal(structured.expense_total, 0);
    for (const document of [structured, record]) {
      assert.equal(document.candidate_name, "Example Candidate");
      assert.equal(document.office, "Attorney General", "The office on the form supersedes the directory office");
      assert.equal(document.candidate_form_sha256, entry.sha256);
    }
    const fetchEntry: NvSosFetchLogEntry = { ...entry, source_type: "campaign_finance_report", status: "success_html",
      http_status: 200, bytes: html.length, content_type: "text/html", required_cookies: [], used_cookie_file: false, error: null };
    assert.equal(buildCampaignFinanceDashboard([record], [fetchEntry]).summary.lastFetchedAt, entry.fetched_at);
    assert.equal(buildCampaignFinanceDashboard([record], [{ ...fetchEntry, sha256: sha256("changed") }]).summary.lastFetchedAt, null);
    assert.equal(buildCampaignFinanceDashboard([record], [{ ...fetchEntry, source_url: source + "?another" }]).summary.lastFetchedAt, null);
    const other = { ...record, office: "Commissioner", source_url: source + "?county", amended: false, total_contributions: 0 };
    const summary = (office?: string) => getFinanceSummaryForProfile("Example Candidate", [record, other], [], null, office).summary;
    assert.equal(summary("Attorney General").totalContributions, 2123.45);
    assert.equal(summary("Commissioner").totalContributions, 0, "One office's amendment must never replace another office's filing");
    assert.equal(summary().totalContributions, null);
    assert.equal(buildCampaignFinanceDashboard([record, other]).summary.totalContributions, null);
    assert.equal(buildCampaignFinanceDashboard([{ ...record, candidate_form_sha256: undefined }]).summary.reportCount, 0);
    const original = { ...record, amended: false, source_url: source + "?original", total_contributions: 400 };
    assert.equal(buildCampaignFinanceDashboard([{ ...original, office: "ATTORNEY GENERAL" }, record]).summary.totalContributions, 2123.45);
    const legal = { ...record, source_url: source + "?fund", filing_kind: "legal_defense" as const };
    const dashboard = buildCampaignFinanceDashboard([original, legal, record]);
    assert.equal(dashboard.summary.reportCount, 1);
    assert.equal(dashboard.summary.totalContributions, 2123.45);
    assert.equal(buildCampaignFinanceDashboard([record, { ...record, source_url: source + "?amended2" }]).summary.totalContributions, null);
    assert.equal(buildCampaignFinanceDashboard([{ ...record, report_period: "1. Total Monetary Contributions Received in Excess of $100" }]).summary.totalContributions, null);

    put("data/generated/nv-sos-fetch-log.json", [{ ...entry, status: "blocked_access_denied", cached_path: null }]);
    put("data/generated/nv-sos-discovered-sources.json", []);
    script("discover-from-html");
    assert.equal(get("discovered-sources")[0].source_url, discovered[0].source_url);
    script("extract-documents");
    script("operational-status");
    assert.equal(get("operational-status").last_successful_live_fetch_at, null);
    assert.equal(get("extracted-documents").length, 1);
    put(entry.cached_path, html + "tampered");
    assert.match(script("reprocess-cache"), /hash mismatch/);
    assert.deepEqual(get("campaign-finance-records"), [record]);
    put(entry.cached_path, html);
    const tools = path.join(root, "test-tools");
    const stub = (command: string, output: string) => {
      put("test-tools/" + command, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(output)})\n`);
      chmodSync(path.join(tools, command), 0o755);
    };
    const pdf = "%PDF-1.7\nTest PDF for isolated cutover to the native extractor\n%%EOF\n";
    const pdfEntry = { ...entry, source_id: "attachment", source_type: "show_document", source_url: pdfUrl, cached_path: "data/raw/nv-sos/pdfs/document.pdf", status: "success_pdf", sha256: sha256(pdf) };
    put(pdfEntry.cached_path, pdf);
    put("data/generated/nv-sos-fetch-log.json", [pdfEntry]);
    stub("pdfinfo", "Pages: 1\n");
    stub("pdftotext", report + "\f");
    script("extract-documents", { ...process.env, PATH: tools });
    assert.equal(get("extracted-documents").find((row: { source_id: string }) => row.source_id === "attachment").extraction_method, "pdf_embedded_text");
    assert.match(script("reprocess-cache"), /Reprocessed/);
    assert.equal(get("campaign-finance-records").length, 2);
    assert.equal(get("campaign-finance-records")[1].total_expenses, 0);
    assert.equal(buildCampaignFinanceDashboard(get("campaign-finance-records")).summary.reportCount, 1, "Unchecked PDF filer types must remain out of candidate totals");
    stub("pdfinfo", "Pages: 16\n");
    assert.throws(() => script("extract-documents", { ...process.env, PATH: tools }), /Incomplete or unlinked evidence/);
    assert.equal(get("campaign-finance-records").length, 2);
    console.log("Nevada SoS document tests passed for discovery, response validation, blocked cache retention, filing amounts, periods and amendments.");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
