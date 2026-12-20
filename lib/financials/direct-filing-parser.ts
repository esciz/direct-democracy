import { createHash } from "node:crypto";
import { matchesObservedLines } from "./state-quarters";
import { filingKind } from "../nv-sos/filing";
import { stripHtml } from "../nv-sos/pipeline";
import { districtMatchesOffice, reportingQuarter, sosReportKey, validSosReportUrl, type DirectReport } from "./direct-filings";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function day(text: string) {
  const m = /^([A-Z][a-z]{2}) (\d\d?),? (20\d\d)$/.exec(text);
  if (!m || !months.includes(m[1])) return null;
  const value = [m[3], String(months.indexOf(m[1]) + 1).padStart(2, "0"), m[2].padStart(2, "0")].join("-");
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value) ? value : null;
}

function text(html: string) {
  return stripHtml(html).replace(/\s+/g, " ").trim();
}

function isChecked(tag: string) {
  return /\schecked(?:\s*=|\s|\/?>)/i.test(tag);
}

function cents(cell: string) {
  const match = /^\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})$/.exec(cell);
  const value = match && Number(match[1].replace(/[,.]/g, ""));
  return value !== null && Number.isSafeInteger(value) ? value : null;
}

export const maxFormBytes = 8 * 1024 * 1024;

export function hasCandidateHeader(bytes: Buffer) {
  return /<td\b[^>]{0,180}\bid=["'][^"']{0,100}_mobjReportSummary_tdCandidateNameCell["']/i.test(bytes.toString("utf8"));
}

// The HTML form contains every filing deadline and cumulative totals. Select
// exactly one checked quarter and reconcile this-period amounts, in cents.
// Only the public header and summary rows are projected. No address, contact
// field, donor schedule, ASP.NET state or signature enters the worker cache.
export function parseDirectFiling(bytes: Buffer, sourceUrl: string, time:
  { retrievedAt: string; extractedAt?: never } | { extractedAt: string; retrievedAt?: never }): DirectReport | null {
  if (!validSosReportUrl(sourceUrl) || bytes.length > maxFormBytes) return null;
  const html = bytes.toString("utf8").replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, " ");
  const title = text(html.match(/<title\b[^>]*>([^<]{1,200})<\/title>/i)?.[1] ?? "");
  const heading = /^(20\d\d) Contributions & Expenses Report #([1-4])( \(Amended\))?(?: - Secretary of State of Nevada)?$/i.exec(title);
  if (!heading) return null;
  const dates = reportingQuarter(Number(heading[1]), Number(heading[2]));
  const form = html.split(/_mobjReportSummary_trAffirmationsAndSignature/i)[0];
  if (!dates || filingKind(form) !== "candidate") return null;
  const checks = [...form.matchAll(/<input\b[^>]{1,550}>/gi)].map(m => m[0]);
  const amendments = checks.filter(t => /\bid=["'][^"']*_mobjReportSummary_chkAMENDED["']/i.test(t));
  if (amendments.length !== 1 || isChecked(amendments[0]) !== Boolean(heading[3])) return null;
  const header = (field: string) => {
    const matches = [...form.matchAll(new RegExp(`<td\\b[^>]{0,180}\\bid=["'][^"']{0,100}_mobjReportSummary_td${field}Cell["'][^>]*>([^<]{0,150})</td>`, "gi"))];
    return matches.length === 1 ? text(matches[0][1]) : null;
  };
  const candidate = header("CandidateName"), office = header("Office"), district = header("District");
  if (!candidate || !office || district === null || /office not specified/i.test(office)) return null;
  if (!districtMatchesOffice(office, district)) return null;
  const stamps = [...form.matchAll(/>\s*FILED\s*<\/td>\s*<\/tr>\s*<tr[^>]*>\s*<td[^>]*>([\s\S]{1,90}?)<\/td>/gi)];
  const filedOn = stamps.length === 1 && day(text(stamps[0][1]));
  if (!filedOn || filedOn < dates.periodEnd || filedOn > (time.retrievedAt ?? time.extractedAt).slice(0,10)) return null;

  let periodCount = 0, summary = false, expenses = false;
  const lines = new Map<number, number>(), cumulative = new Map<number, number>();
  for (const fragment of form.split(/<tr\b[^>]*>/i).slice(1)) {
    const row = fragment.split(/<\/tr>/i, 1)[0];
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => text(m[1]));
    const label = cells[0] ?? "";
    if (/Period:/i.test(row) && [...row.matchAll(/<input\b[^>]*>/gi)].some(m => isChecked(m[0]))) {
      const period = /^Report #([1-4]) - Due .{1,40} Period: (.+?) - (.+)$/.exec(text(row));
      const links = [...row.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)];
      if (links.length !== 1 || !period || period[1] !== heading[2] ||
          day(period[2]) !== dates.periodStart || day(period[3]) !== dates.periodEnd) return null;
      // The selected row must identify this exact form. The state viewer may
      // instead point an obsolete original at a newer amendment.
      let canonical: string;
      try { canonical = new URL(links[0][1], sourceUrl).href; } catch { return null; }
      if (sosReportKey(canonical) !== sosReportKey(sourceUrl)) return null;
      periodCount++;
    }
    if (label === "CONTRIBUTIONS SUMMARY") {
      if (summary || cells[1] !== "This Period" || !/^Cumulative\b/.test(cells[2])) return null;
      summary = true;
    }
    if (label === "EXPENSES SUMMARY") expenses = true;
    if (!summary) continue;
    const n = Number(label.match(/^(\d{1,2})\. /)?.[1]);
    if (!n || n > 12) continue;
    if (n !== lines.size + 1 || (n >= 9) !== expenses ||
        (n === 8 && label !== "8. Total Amount of All Contributions (Add Lines 1 through 7)") ||
        (n === 12 && label !== "12. Total Amount of All Expenses (Add Lines 9 through 11)")) return null;
    const values = cells.slice(1).filter(Boolean);
    if (values.length !== 2 || cents(values[1]) === null) return null;
    const amount = cents(values[0]);
    if (amount === null) return null;
    lines.set(n, amount);
    cumulative.set(n, cents(values[1])!);
  }
  if (periodCount !== 1 || lines.size !== 12) return null;
  if (!matchesObservedLines(sourceUrl, [...lines.values()], cumulative.get(8)!, cumulative.get(12)!)) return null;
  const raisedCents = lines.get(8)!, spentCents = lines.get(12)!;
  const sum = (ns: number[]) => ns.reduce((s, n) => s + lines.get(n)!, 0);
  if (raisedCents !== sum([1,2,3,4,5,6,7]) || spentCents !== sum([9,10,11])) return null;
  return {
    sourceKind: "nevada_sos", sourceUrl, sha256: createHash("sha256").update(bytes).digest("hex"),
    retrievedAt: time.retrievedAt ?? null, extractedAt: time.extractedAt ?? null,
    status: time.retrievedAt ? "verified" : "archived", candidate, office, ...dates,
    filedOn, amended: Boolean(heading[3]), raisedCents, spentCents,
  };
}
