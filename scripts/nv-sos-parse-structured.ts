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
  type NvSosExtractedDocument,
  type NvSosExpandedSource,
  type NvSosSource,
  type NvSosStructuredDocument,
} from "../lib/nv-sos/pipeline";

type StructuredSource = NvSosSource | NvSosExpandedSource;

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].replace(/\s+/g, " ").trim();
  }
  return null;
}

function parseYear(text: string, fallback: number | null) {
  const year = firstMatch(text, [/\b(20\d{2})\s+(?:Candidate Financial Disclosure|Annual CE Filing|Annual Financial Disclosure|CE Report)/i, /\bYear\s+(\d{4})\b/i]);
  return year ? Number(year) : fallback;
}

function parseCandidateName(text: string, source: StructuredSource | undefined) {
  if (source?.source_type === "candidate_filing" || source?.source_type === "campaign_finance_archive") return source.candidate_name ?? null;
  if (source?.source_url.includes("ExpenseResults.aspx")) return source.candidate_name ?? null;
  const candidateName =
    source?.candidate_name ??
    firstMatch(text, [
      /Candidate\s+Name\s*:?\s*([^\n\t]+)/i,
      /Candidate\s*:?\s*([^\n\t]+)/i,
      /Filer\s+Name\s*:?\s*([^\n\t]+)/i,
      /Entity\s+Name\s*:?\s*([^\n\t]+)/i,
      /Follow this Candidate\s+([^\n]+)/i,
    ]);
  if (!candidateName) return null;
  if (
    candidateName.length > 120 ||
    /Party or Nonpartisan|Office Sought|Reports and Financial Disclosures|or appointed|registered or required|NRS 294A|LEGAL DEFENSE FUND|What is this|nonprofit corporation|Recall Committee/i.test(candidateName)
  ) {
    return null;
  }
  return candidateName;
}

function parseOffice(text: string, source: StructuredSource | undefined) {
  const office =
    source?.office_name ??
    firstMatch(text, [
      /Office\s+Sought\s*:?\s*([^\n\t]+)/i,
      /\bOffice\s*:?\s*([^\n\t]+)/i,
      /District\s*:?\s*([^\n\t]+)/i,
    ]);
  if (!office) return null;
  if (/Residential Address|Filed Date|Nevada Commission on Ethics|complete list/i.test(office)) return null;
  return office;
}

function confidenceFor(document: NvSosStructuredDocument) {
  let score = 0.2;
  if (document.candidate_name) score += 0.15;
  if (document.office) score += 0.1;
  if (document.filing_report_type) score += 0.15;
  if (document.contribution_total !== null || document.expense_total !== null || document.cash_on_hand !== null) score += 0.25;
  if (document.itemized_contributors.length || document.itemized_payees.length) score += 0.15;
  return Math.min(0.95, Number(score.toFixed(2)));
}

export async function parseStructured(extracted: NvSosExtractedDocument[]) {
  const seedSources = await readJsonFile<NvSosSource[]>(NV_SOS_PATHS.seedSources, []);
  const discoveredSources = await readJsonFile<NvSosSource[]>(NV_SOS_PATHS.generatedSources, []);
  const expandedSources = await readJsonFile<NvSosExpandedSource[]>(NV_SOS_PATHS.expandedSources, []);
  const sourceById = new Map<string, StructuredSource>([
    ...seedSources.map((source) => [source.id, source] as const),
    ...discoveredSources.map((source) => [source.id, source] as const),
    ...expandedSources.map((source) => [source.source_id, source] as const),
  ]);
  const parsed: NvSosStructuredDocument[] = [];

  for (const document of extracted) {
    if (document.needs_ocr || document.source_url.startsWith("local-cache:")) continue;
    const metadata = sourceById.get(document.source_id);
    const source = metadata?.source_url === document.source_url ? metadata : undefined;
    const text = await readFile(path.join(process.cwd(), document.text_path), "utf8");
    const filing = parseFinanceFiling(text);
    const candidate = document.filing_kind === "candidate";
    const form = candidate ? await candidateFormIdentity(document, text) : null;
    const reportSource = document.source_type === "campaign_finance_report" || document.source_type === "show_document";
    const title = text.trimStart().split(/\r?\n/, 1)[0];
    const reportType = reportSource ? filing.heading?.report ?? inferReportType(title) : null;
    const structured: NvSosStructuredDocument = {
      source_id: document.source_id,
      source_url: document.source_url,
      source_type: document.source_type,
      cached_path: document.cached_path,
      text_path: document.text_path,
      parsed_at: new Date().toISOString(),
      candidate_form_sha256: form?.candidate_form_sha256,
      candidate_name: candidate ? form?.candidate_name ?? null : document.source_type === "show_document" && !reportType ? null : parseCandidateName(text, source),
      office: candidate ? form?.office ?? null : parseOffice(text, source),
      jurisdiction: candidate && form?.office !== source?.office_name ? null : source?.jurisdiction ?? firstMatch(text, [/Jurisdiction\s*:?\s*([^\n\t]+)/i]) ?? "Nevada",
      election_year: filing.heading?.year ?? parseYear(text, source?.election_year ?? null),
      filing_report_type: reportType,
      report_period: reportSource ? filing.period : null,
      contribution_total: reportSource ? filing.contributions : null,
      expense_total: reportSource ? filing.expenses : null,
      cash_on_hand: reportSource ? filing.cash : null,
      itemized_contributors: reportSource ? filing.contributors : [],
      itemized_payees: reportSource ? filing.payees : [],
      parse_confidence: 0,
      unmatched: false,
    };

    structured.parse_confidence = confidenceFor(structured);
    structured.unmatched = !structured.candidate_name;
    parsed.push(structured);
  }

  return parsed;
}

async function main() {
  const extracted = await readJsonFile<NvSosExtractedDocument[]>(NV_SOS_PATHS.extractedDocuments, []);
  if (!extracted.length) return;
  const parsed = await parseStructured(extracted);
  await writeJsonFile(NV_SOS_PATHS.structuredDocuments, parsed);
  console.log(`Parsed ${parsed.length} Nevada SoS structured document(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
