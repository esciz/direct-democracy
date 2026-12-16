import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { atomicFinancialWrite } from "../lib/financials/source-cache";
import { extractPdfTextIsolated } from "../lib/public-meetings/pdf-native-text";
import { filingKind } from "../lib/nv-sos/filing";
import { classifySosResponse } from "../lib/nv-sos/retrieval";
import {
  ensureNvSosDirs,
  inferReportType,
  listFilesRecursive,
  NV_SOS_PATHS,
  readJsonFile,
  sha256,
  stripHtml,
  type NvSosExtractedDocument,
  type NvSosFetchLogEntry,
} from "../lib/nv-sos/pipeline";

const execFileAsync = promisify(execFile);
const maxBytes = 50 * 1024 * 1024;
const workerPath = fileURLToPath(new URL("./workers/public-meeting-pdf-text.mjs", import.meta.url));

async function extractPdfOcr(cachedPath: string, pages: number | null | undefined) {
  // Do not promote a scan based on just the first three pages of a filing.
  if (!pages || pages > 12) return "";
  const tempDir = await mkdtemp(path.join(tmpdir(), "nv-sos-ocr-"));
  try {
    const signal = AbortSignal.timeout(120_000);
    const imagePrefix = path.join(tempDir, "page");
    await execFileAsync("pdftoppm", ["-f", "1", "-l", String(pages), "-scale-to", "2200", "-png", cachedPath, imagePrefix], { signal });
    const images = (await readdir(tempDir)).filter(file => file.endsWith(".png")).sort();
    if (images.length !== pages) return "";
    const chunks: string[] = [];
    for (const image of images) {
      const { stdout } = await execFileAsync("tesseract", [path.join(tempDir, image), "stdout"], { signal });
      if (stdout.trim().length < 80) return "";
      chunks.push(stdout.trim());
    }
    return chunks.join("\f");
  } catch {
    return "";
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

type Input = Pick<NvSosFetchLogEntry, "source_id" | "source_url" | "source_type" | "cached_path" | "sha256" | "status">;

async function extractDocument(entry: Input): Promise<NvSosExtractedDocument> {
  const contentKind = entry.status === "success_pdf" ? "pdf" : "html";
  const root = contentKind === "pdf" ? NV_SOS_PATHS.pdfDir : NV_SOS_PATHS.htmlDir;
  if (!entry.cached_path) throw new Error("Missing cache path");
  const cachedPath = path.resolve(entry.cached_path);
  if (!cachedPath.startsWith(root + path.sep) || (await stat(cachedPath)).size > maxBytes) throw new Error("Invalid cache location or size");
  const buffer = await readFile(cachedPath);
  const digest = sha256(buffer);
  if (digest !== entry.sha256 || classifySosResponse(null, buffer, 200, entry.source_url) !== entry.status) {
    throw new Error("Cache bytes disagree with the original download");
  }
  let text = "";
  let extractionMethod: NvSosExtractedDocument["extraction_method"] = "html_text";
  let kind: NvSosExtractedDocument["filing_kind"] = "unknown";
  if (contentKind === "pdf") {
    const native = await extractPdfTextIsolated(cachedPath, { maxBytes, workerPath });
    if (native.coverage === "complete" && !native.failureReason && native.text.trim().length >= 80) {
      text = native.text.trim();
      extractionMethod = "pdf_embedded_text";
    } else {
      const ocr = await extractPdfOcr(cachedPath, native.pagesDetected);
      text = ocr || native.text.trim();
      extractionMethod = ocr ? "pdf_ocr_text" : "pdf_text_pending_ocr";
    }
  } else {
    const html = buffer.toString("utf8");
    kind = filingKind(html);
    text = stripHtml(html);
  }
  const textHash = sha256(text + "\n");
  const textPath = path.join(NV_SOS_PATHS.textDir, contentKind === "html" ? `${digest}.txt` : `${digest}-${textHash}.txt`);
  await atomicFinancialWrite(textPath, text + "\n");
  return {
    source_id: entry.source_id,
    source_url: entry.source_url,
    source_type: entry.source_type,
    content_kind: contentKind,
    sha256: digest,
    cached_path: entry.cached_path,
    text_path: path.relative(process.cwd(), textPath),
    text_sha256: textHash,
    filing_kind: kind,
    extracted_at: new Date().toISOString(),
    title: contentKind === "html" ? text.split("\n")[0]?.trim().slice(0, 160) || null : inferReportType(text),
    text_length: text.length,
    extraction_method: extractionMethod,
    needs_ocr: extractionMethod === "pdf_text_pending_ocr",
  };
}

async function main() {
  await ensureNvSosDirs();
  const [seed, expanded, previous] = await Promise.all([
    readJsonFile<NvSosFetchLogEntry[]>(NV_SOS_PATHS.fetchLog, []),
    readJsonFile<NvSosFetchLogEntry[]>(NV_SOS_PATHS.expandedFetchLog, []),
    readJsonFile<NvSosExtractedDocument[]>(NV_SOS_PATHS.extractedDocuments, []),
  ]);
  // Cache filenames are truncated and can collide. Recover a previous response
  // only from its exact URL, source ID and recorded content hash.
  const queue = new Map<string, Input>();
  const key = (entry: Input | NvSosExtractedDocument) => JSON.stringify([entry.source_id, entry.source_url]);
  for (const document of previous) {
    queue.set(key(document), { ...document, status: document.content_kind === "pdf" ? "success_pdf" : "success_html" });
  }
  for (const entry of [...seed, ...expanded].sort((a, b) => a.fetched_at.localeCompare(b.fetched_at))) {
    if (entry.status === "success_pdf" || entry.status === "success_html") queue.set(key(entry), entry);
  }
  if (!queue.size && !seed.length && !expanded.length) {
    for (const dir of [NV_SOS_PATHS.pdfDir, NV_SOS_PATHS.htmlDir]) {
      const pdf = dir === NV_SOS_PATHS.pdfDir;
      for (const file of await listFilesRecursive(dir)) {
        if (!(pdf ? /\.pdf$/i : /\.html?$/i).test(file) || (await stat(file)).size > maxBytes) continue;
        const relative = path.relative(process.cwd(), file);
        queue.set(relative, {
          source_id: `manual-cache-${path.basename(file)}`, source_type: pdf ? "show_document" : "campaign_finance_report",
          source_url: `local-cache:${relative}`, cached_path: relative,
          sha256: sha256(await readFile(file)), status: pdf ? "success_pdf" : "success_html",
        });
      }
    }
  }
  if (!queue.size) throw new Error("No source evidence available. Previous parsed filings retained.");
  const results = new Map(previous.map(document => [key(document), document]));
  let rejected = 0;
  for (const [id, input] of queue) {
    try {
      const document = await extractDocument(input);
      if (document.needs_ocr && results.get(id)?.needs_ocr === false) throw new Error("New version needs OCR");
      results.set(id, document);
    } catch {
      rejected++;
    }
  }
  const extracted = [...results.values()];
  if (extracted.length) await atomicFinancialWrite(NV_SOS_PATHS.extractedDocuments, JSON.stringify(extracted) + "\n");
  console.log(`[nv-sos] ${extracted.length} source records, ${extracted.filter(entry => entry.needs_ocr).length} pending OCR, ${rejected} rejected cache entries.`);
  if (rejected || !extracted.some(document => !document.needs_ocr && !document.source_url.startsWith("local-cache:"))) {
    throw new Error("Incomplete or unlinked evidence. Previous parsed filings retained.");
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
