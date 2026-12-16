import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { atomicFinancialWrite } from "../lib/financials/source-cache";
import { filingKind } from "../lib/nv-sos/filing";
import { NV_SOS_PATHS, readJsonFile, sha256, stripHtml, type NvSosExtractedDocument, type NvSosStructuredDocument } from "../lib/nv-sos/pipeline";
import { parseCampaignFinance } from "./nv-sos-parse-campaign-finance";
import { parseStructured } from "./nv-sos-parse-structured";

// Scheduled workers have no interactive SoS session. Re-interpret a complete
// evidence snapshot locally, never infer retrieval dates from restored files.
export async function reprocessCachedFilings() {
  const documents = await readJsonFile<NvSosExtractedDocument[]>(NV_SOS_PATHS.extractedDocuments, []);
  if (!documents.length) return "no extraction index";
  let bytes = 0;
  for (const document of documents) {
    const raw = path.resolve(document.cached_path);
    const sidecar = path.resolve(document.text_path);
    const root = document.content_kind === "html" ? NV_SOS_PATHS.htmlDir : NV_SOS_PATHS.pdfDir;
    const textName = document.content_kind === "html" ? document.sha256 : document.sha256 + "-" + document.text_sha256;
    if (!/^[a-f0-9]{64}(?:-[a-f0-9]{64})?$/.test(textName) || !raw.startsWith(root + path.sep) || sidecar !== path.join(NV_SOS_PATHS.textDir, textName + ".txt")) return "unexpected cache path";
    const rawSize = await stat(raw).catch(() => null);
    const textSize = await stat(sidecar).catch(() => null);
    if (!rawSize?.isFile() || !textSize?.isFile()) return "incomplete snapshot";
    bytes += rawSize.size + textSize.size;
    if (rawSize.size > 50 * 1024 * 1024 || textSize.size > 8 * 1024 * 1024 || bytes > 256 * 1024 * 1024) return "cache exceeds worker budget";
    const source = await readFile(raw);
    const text = await readFile(sidecar, "utf8");
    if (sha256(source) !== document.sha256) return "source hash mismatch";
    if (document.content_kind === "html") {
      const html = source.toString("utf8");
      if (stripHtml(html) !== text.trim()) return "HTML text mismatch";
      document.filing_kind = filingKind(html);
    } else if (sha256(text) !== document.text_sha256) return "PDF text hash missing or mismatched";
  }

  const records = await parseCampaignFinance(documents);
  const structured = await parseStructured(documents);
  const oldRecords = await readJsonFile<typeof records>(NV_SOS_PATHS.campaignFinanceRecords, []);
  const oldStructured = await readJsonFile<NvSosStructuredDocument[]>(NV_SOS_PATHS.structuredDocuments, []);
  for (const [prior, next] of [[oldRecords, records], [oldStructured, structured]] as const) {
    const urls = new Set(next.map(item => item.source_url));
    if (prior.some(record => !urls.has(record.source_url))) return "would drop existing records";
  }

  // A daily replay of identical evidence is neither a fresh check nor a
  // changed result. Preserve original parse dates and avoid checkpoint churn.
  const byId = new Map(oldStructured.map(record => [record.source_id, record]));
  for (const record of structured) {
    const prior = byId.get(record.source_id);
    if (prior && JSON.stringify({ ...record, parsed_at: prior.parsed_at }) === JSON.stringify(prior)) record.parsed_at = prior.parsed_at;
  }
  if (JSON.stringify(oldRecords) === JSON.stringify(records) && JSON.stringify(oldStructured) === JSON.stringify(structured)) return "already up to date";
  await atomicFinancialWrite(NV_SOS_PATHS.campaignFinanceRecords, JSON.stringify(records) + "\n");
  await atomicFinancialWrite(NV_SOS_PATHS.structuredDocuments, JSON.stringify(structured) + "\n");
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  reprocessCachedFilings().then(reason => {
    console.log(reason ? `[nv-sos] Retained previous results (${reason}).` : "[nv-sos] Reprocessed validated cached evidence.");
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
