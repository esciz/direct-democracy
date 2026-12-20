import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseFinanceFiling } from "../lib/nv-sos/filing";
import { candidateFormIdentity } from "./nv-sos-candidate-identity";

import {
  inferReportType,
  NV_SOS_PATHS,
  readJsonFile,
  writeJsonFile,
  type NvSosCampaignFinanceRecord,
  type NvSosExpandedSource,
  type NvSosExtractedDocument,
  type NvSosSource,
} from "../lib/nv-sos/pipeline";

type FinanceSource = NvSosSource | NvSosExpandedSource;

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].replace(/\s+/g, " ").trim();
  }
  return null;
}

function sourceCandidateName(source: FinanceSource | undefined) {
  return source && "candidate_name" in source ? source.candidate_name : null;
}

function sourceOfficeName(source: FinanceSource | undefined) {
  return source && "office_name" in source ? source.office_name : null;
}

function cleanCandidateName(value: string | null, source: FinanceSource | undefined) {
  if (source?.source_url.includes("ExpenseResults.aspx")) return null;
  if (
    !value ||
    value.length > 120 ||
    /Party or Nonpartisan|Office Sought|Reports and Financial Disclosures|or appointed|registered or required|NRS 294A|LEGAL DEFENSE FUND|What is this|nonprofit corporation|Recall Committee/i.test(value)
  ) {
    return null;
  }
  return value;
}

function parseYear(text: string, source: FinanceSource | undefined) {
  const fromSource = source && "election_year" in source ? source.election_year : null;
  const year = firstMatch(text, [/\b(20\d{2})\s+(?:Candidate Financial Disclosure|Annual CE Filing|Annual Financial Disclosure|CE Report)/i, /\bReport\s+Year\s*:?\s*(20\d{2})/i]);
  return year ? Number(year) : fromSource ?? null;
}

function confidenceFor(record: NvSosCampaignFinanceRecord) {
  let score = 0.2;
  if (record.candidate_name) score += 0.2;
  if (record.office) score += 0.1;
  if (record.report_name) score += 0.15;
  if (record.total_contributions !== null || record.total_expenses !== null || record.cash_on_hand !== null) score += 0.25;
  if (record.itemized_contributors.length || record.itemized_expenses.length) score += 0.15;
  return Math.min(0.95, Number(score.toFixed(2)));
}

export async function parseCampaignFinance(extracted: NvSosExtractedDocument[]) {
  const [seedSources, expandedSources] = await Promise.all([
    readJsonFile<NvSosSource[]>(NV_SOS_PATHS.seedSources, []),
    readJsonFile<NvSosExpandedSource[]>(NV_SOS_PATHS.expandedSources, []),
  ]);
  const sourceById = new Map<string, FinanceSource>([
    ...seedSources.map((source) => [source.id, source] as const),
    ...expandedSources.map((source) => [source.source_id, source] as const),
  ]);
  const records: NvSosCampaignFinanceRecord[] = [];

  for (const document of extracted) {
    if (document.source_type !== "campaign_finance_report" && document.source_type !== "show_document") continue;
    if (document.needs_ocr || document.source_url.startsWith("local-cache:")) continue;
    const metadata = sourceById.get(document.source_id);
    const source = metadata?.source_url === document.source_url ? metadata : undefined;
    const text = await readFile(path.join(process.cwd(), document.text_path), "utf8");
    const filing = parseFinanceFiling(text);
    const candidate = document.filing_kind === "candidate";
    const form = candidate ? await candidateFormIdentity(document, text) : null;
    if (document.source_type === "show_document" && !filing.heading) continue;
    const reportName = filing.heading?.report ?? inferReportType(`${document.title ?? ""}\n${source && "discovery_context" in source ? source.discovery_context.link_text ?? "" : ""}\n${text}`);
    const record: NvSosCampaignFinanceRecord = {
      source_id: document.source_id,
      source_url: document.source_url,
      cached_path: document.cached_path,
      candidate_form_sha256: form?.candidate_form_sha256,
      candidate_name: candidate ? form?.candidate_name ?? null : cleanCandidateName(
        sourceCandidateName(source) ?? firstMatch(text, [/Candidate\s+Name\s*:?\s*([^\n\t]+)/i, /Candidate\s*:?\s*([^\n\t]+)/i, /Filer\s+Name\s*:?\s*([^\n\t]+)/i]),
        source,
      ),
      office: candidate ? form?.office ?? null : sourceOfficeName(source) ?? firstMatch(text, [/Office\s+Sought\s*:?\s*([^\n\t]+)/i, /\bOffice\s*:?\s*([^\n\t]+)/i]),
      report_name: reportName,
      filing_kind: document.filing_kind ?? "unknown",
      amended: filing.heading?.amended,
      report_year: filing.heading?.year ?? parseYear(text, source),
      report_period: filing.period,
      total_contributions: filing.contributions,
      total_expenses: filing.expenses,
      cash_on_hand: filing.cash,
      itemized_contributors: filing.contributors,
      itemized_expenses: filing.payees,
      parse_confidence: 0,
      unmatched: false,
    };
    record.unmatched = !record.candidate_name;
    record.parse_confidence = confidenceFor(record);
    records.push(record);
  }

  return records;
}

async function main() {
  const extracted = await readJsonFile<NvSosExtractedDocument[]>(NV_SOS_PATHS.extractedDocuments, []);
  if (!extracted.length) return;
  const records = await parseCampaignFinance(extracted);
  await writeJsonFile(NV_SOS_PATHS.campaignFinanceRecords, records);
  console.log(`Parsed ${records.length} Nevada SoS campaign finance record(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
