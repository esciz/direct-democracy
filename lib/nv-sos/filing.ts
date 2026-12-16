import type { NvSosCampaignFinanceRecord } from "./pipeline";

// The C&E form prints every filing deadline and every possible filer type.
// The title and checked fields identify which report the document actually is.
export function filingKind(html: string): NonNullable<NvSosCampaignFinanceRecord["filing_kind"]> {
  const checked = [...html.matchAll(/<input\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter(tag => /\schecked(?:\s*=|\s|\/?>)/i.test(tag))
    .map(tag => tag.match(/\bid=["'][^"']*ReportSummary_chk(\w+)["']/i)?.[1].toUpperCase());
  if (checked.includes("LEGALDEFENSE")) return "legal_defense";
  if (checked.includes("PAC") || checked.includes("PARTY")) return "committee";
  if (checked.includes("CANDIDATE")) return "candidate";
  return "unknown";
}

function parseHeading(text: string) {
  const heading = text.trimStart().slice(0, 350).match(/^(20\d{2})\s+Contributions\s*(?:&|and)\s*Expenses\s+(?:Report\s*#\s*([1-4])|Annual (?:CE )?Filing)\b(\s*\(Amended\))?/i);
  if (!heading) return null;
  const report = heading[2] ? `CE Report ${heading[2]}` : "Annual CE Filing";
  const year = Number(heading[1]);
  const key = heading[2] ? `Report #${heading[2]}` : "Annual Filing";
  const beforeTotals = text.split(/CONTRIBUTIONS\s+SUMMARY/i, 1)[0].replace(/\s+/g, " ");
  const periodRow = [...beforeTotals.matchAll(/\b(Report #\d|Annual Filing)\s*[-–]\s*Due [^:]{1,40} Period:\s*([A-Z][a-z]+ \d{1,2}, (20\d{2}) [-–] [A-Z][a-z]+ \d{1,2}, (20\d{2}))/gi)]
    .find(match => match[1].toLowerCase() === key.toLowerCase() && Number(match[3]) === year && Number(match[4]) === year);
  return { year, report, amended: Boolean(heading[3]), period: periodRow?.[2] ?? null };
}

function dollars(value: string) {
  const number = Number(value.replace(/[,$\s]/g, ""));
  return Number.isSafeInteger(Math.round(number * 100)) ? number : null;
}

function summaryAmount(section: string, label: RegExp, twoColumns: boolean) {
  const matches = [...section.matchAll(label)];
  if (matches.length !== 1) return null;
  // Require the amount directly after the complete row label. In the two-column
  // form, a lone amount might be cumulative with a missing "This Period" cell.
  const tail = section.slice(matches[0].index! + matches[0][0].length).trimStart();
  const amounts = tail.match(/^(\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d.])(?:\s+(\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d.]))?/);
  if (!amounts || Boolean(amounts[2]) !== twoColumns) return null;
  return dollars(amounts[1]);
}

// Only explicit transaction rows are supported. A form heading, instructions or
// threshold mentioning "contributions" does not identify a donor.
function transactions(text: string, kind: "incoming" | "outgoing") {
  const label = kind === "incoming" ? /^(?:contributor|donor):\s*/i : /^(?:payee|vendor):\s*/i;
  return text.split(/\r?\n/).flatMap(line => {
    const row = line.trim();
    if (!label.test(row)) return [];
    const match = row.replace(label, "").match(/^([^$]{2,140}?)\s+(\d{1,2}\/\d{1,2}\/\d{4}|20\d\d-\d\d-\d\d)\s+(\$\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})$/);
    if (!match || !/[a-z]/i.test(match[1]) || /\b(?:total|summary|address)\b/i.test(match[1])) return [];
    const amount = dollars(match[3]);
    return amount == null ? [] : [{ name: match[1].trim(), amount, date: match[2] }];
  });
}

export function parseFinanceFiling(text: string) {
  const heading = parseHeading(text);
  const summary = text.split(/\bAFFIRMATION\b/i, 1)[0].replace(/\s+/g, " ");
  const paired = /\bThis Period\s+Cumulative\b/i.test(summary);
  const contributions = summaryAmount(summary, /\bTotal Amount of All Contributions\s*\(Add Lines [0-9]+ (?:through|and) [0-9]+\)/gi, paired);
  const expenses = summaryAmount(summary, /\bTotal Amount of All Expenses\s*\(Add Lines [0-9]+ (?:through|and) [0-9]+\)/gi, paired);
  // Single-column PDFs may print a short, explicit total instead. Never
  // substitute "total monetary ... in excess of $100" or a table subtotal.
  const shortForm = !/\b(?:Cumulative|Contributions Summary|Expenses Summary)\b/i.test(summary);
  const period = text.match(/^[ \t]*(?:Reporting Period|Report Period|Period Covered)\s*:[ \t]*([^\r\n]{1,100})\s*$/im)?.[1];
  return {
    heading,
    period: heading?.period ?? (period && /\b20\d\d\b/.test(period) ? period.trim() : null),
    contributions: contributions ?? (shortForm ? summaryAmount(summary, /\b(?:Total Contributions|Total Receipts|Contributions Total)\s*:/gi, false) : null),
    expenses: expenses ?? (shortForm ? summaryAmount(summary, /\b(?:Total Expenses|Total Expenditures|Total Disbursements|Expenditures Total)\s*:/gi, false) : null),
    cash: summaryAmount(summary, /\b(?:Fund balance at the end of the reporting period|Cash on hand\s*:|Ending cash\s*:)/gi, false),
    contributors: transactions(text, "incoming"),
    payees: transactions(text, "outgoing"),
  };
}
