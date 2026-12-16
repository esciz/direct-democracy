import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { summarizeText } from "@/lib/public-meetings/shared";
import { popplerPages, substantivePdfPage, validPageCount, verifiedOcrPages } from "@/lib/public-meetings/pdf-pages";
import { extractPdfTextIsolated, NATIVE_PDF_EXTRACTOR_VERSION, preferredNativePdfBackend, type PdfNativeTextResult } from "@/lib/public-meetings/pdf-native-text";
import { civicEventDay } from "@/lib/events/lifecycle";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const TEXT_DIR = path.join(GENERATED_DIR, "public-meeting-document-text-cache");
const DOCUMENTS_PATH = path.join(GENERATED_DIR, "public-meeting-source-documents.json");
const CACHE_INDEX_PATH = path.join(GENERATED_DIR, "public-meeting-document-cache-index.json");
const OCR_RESULTS_PATH = path.join(GENERATED_DIR, "public-meeting-ocr-results.json");
const VERIFICATION_PATH = path.join(GENERATED_DIR, "public-meeting-content-verification.json");
const OUTPUT_PATH = path.join(GENERATED_DIR, "public-meeting-document-text.json");
const MAX_TEXT_CHARS = Number(process.argv.find(arg => arg.startsWith("--max-text-chars="))?.slice("--max-text-chars=".length) ?? "450000");
const PDF_WORKER_PATH = fileURLToPath(new URL("./workers/public-meeting-pdf-text.mjs", import.meta.url));
const PDF_TIMEOUT_MS = Number(process.argv.find((arg) => arg.startsWith("--pdf-timeout-ms="))?.split("=")[1] ?? process.env.PUBLIC_MEETING_PDF_TIMEOUT_MS ?? "15000");
const PDF_MAX_BYTES = Number(process.argv.find((arg) => arg.startsWith("--max-pdf-bytes="))?.split("=")[1] ?? process.env.PUBLIC_MEETING_PDF_MAX_BYTES ?? String(50 * 1024 * 1024));
const MAX_DOCUMENTS = Number(process.argv.find((arg) => arg.startsWith("--max-documents="))?.split("=")[1] ?? "Infinity");
const MAX_DURATION_MS = Number(process.argv.find((arg) => arg.startsWith("--max-duration-ms="))?.split("=")[1] ?? "Infinity");

type ExtractionMethod = "native_text" | "ocr_text" | "mixed" | "failed";

type SourceDocumentRecord = {
  id: string;
  meetingId: string;
  meetingItemIds: string[];
  bodyId: string | null;
  organizationId: string | null;
  documentType: string;
  sourceUrl: string | null;
  sourcePath: string | null;
  cachedPath: string | null;
  retrievalStatus: string;
  priorityBody: boolean;
  contentHash: string | null;
};

type CacheIndexRecord = {
  documentId: string;
  stableLocalPath: string;
  contentHash: string;
  contentType: string | null;
  fileSize: number;
  extractionStatus?: "pending" | "extracted" | "failed";
};

type DocumentTextRecord = {
  id: string;
  documentId: string;
  meetingId: string;
  meetingItemIds: string[];
  documentType: string;
  sourceUrl: string | null;
  sourcePath: string | null;
  extractedTextPath: string | null;
  extractedTextSha256?: string;
  pdfPageCount?: number;
  ocrPagesUsed?: number[];
  pdfPagesToReview?: number[];
  extractionMethod: ExtractionMethod;
  extractionQuality: "high" | "medium" | "low" | "insufficient";
  textLength: number;
  confidence: number;
  sourceSnippet: string | null;
  ocrAttempted: boolean;
  ocrAvailable: boolean;
  failureReason: string | null;
  extractedAt: string | null;
  lastAttemptAt?: string;
  sourceContentHash?: string | null;
  ocrTextHash?: string | null;
  evaluatedOcrTextHash?: string | null;
  nativeTextFailureReason?: string | null;
  nativeTextCaptureLimit?: number;
  nativeTextExtractorVersion?: number;
  nativeTextExtractor?: "poppler" | "pdf-parse";
  nativeTextEvaluationVersion?: number;
  nativeTextEvaluationBackend?: "poppler" | "pdf-parse";
  nativeTextCoverage?: "complete" | "partial" | "unknown";
  nativeTextPath?: string | null;
  nativeTextSha256?: string | null;
  nativeTextEvidenceVersion?: number;
  nativeSidecarCompleteness?: "complete" | "partial" | "unknown";
  nativeSidecarQuality?: DocumentTextRecord["extractionQuality"];
  nativePagesDetected?: number | null;
  nativePagesWithText?: number | null;
  textCompleteness?: "complete" | "partial" | "unknown";
};

type OcrResultRecord = {
  documentId: string;
  extractedTextPath: string | null;
  textLength: number;
  ocrStatus: string;
  confidence: number | null;
  failureReason: string | null;
  sourceContentHash?: string | null;
  processedAt?: string;
  pagesDetected?: number;
  pagesSucceeded?: number;
  pagesFailed?: number;
  pagesTruncated?: boolean;
  pageResults?: unknown;
  extractedTextHash?: string;
};

type VerificationRecord = { documentId: string; computedHash: string | null; contentHash: string | null; classification: string; quarantine: boolean; verificationVersion?: number };

function readJson<T>(filePath: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

function writeAtomically(filePath: string, value: string) {
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, value);
  renameSync(temporaryPath, filePath);
}

function cleanText(value: string, html = false) {
  // Preserve numbered headings and paragraph boundaries for the downstream topic parser.
  // PDF/OCR text can contain literal angle brackets separated by many pages.
  // Only remove markup from a source actually stored as HTML.
  const content = html ? value.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/?(?:p|div|li|tr|h[1-6])\b[^>]*>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&")
    : value;
  return content.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[\t ]+/g, " ").trim())
    .filter(Boolean).join("\n").slice(0, MAX_TEXT_CHARS);
}

function qualityFor(text: string): DocumentTextRecord["extractionQuality"] {
  if (text.length >= 3000 && /\b(?:motion|second|vote|approved|adopted|roll call|present|absent)\b/i.test(text)) return "high";
  if (text.length >= 1200) return "medium";
  if (text.length >= 300) return "low";
  return "insufficient";
}

function confidenceFor(text: string, method: ExtractionMethod) {
  if (method === "failed") return 0;
  const quality = qualityFor(text);
  const base = method === "native_text" ? 0.72 : method === "ocr_text" ? 0.62 : 0.68;
  const bump = quality === "high" ? 0.2 : quality === "medium" ? 0.12 : quality === "low" ? 0.04 : 0;
  return Number(Math.min(0.95, base + bump).toFixed(2));
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const pdfSource = (file: string, cache?: CacheIndexRecord) => /\.pdf$/i.test(file) || /application\/pdf/i.test(cache?.contentType ?? "");

function readOcrText(record: OcrResultRecord | undefined) {
  if (!record?.extractedTextPath) return { text: "", missing: false, pages: null };
  try {
    const bytes = readFileSync(path.resolve(record.extractedTextPath));
    const raw = bytes.toString("utf8").replace(/\n$/, "");
    const pages = verifiedOcrPages(record.pageResults, record.pagesDetected, raw);
    if ((!record.extractedTextHash || sha256(bytes) === record.extractedTextHash)
      && (!record.pageResults || pages)) return { text: cleanText(raw.replace(/\f/g, "\n")), missing: false, pages };
  } catch { /* Missing or unverifiable OCR cannot be mixed into this revision. */ }
  return { text: "", missing: true, pages: null };
}

const cacheByDocument = new Map(
  readJson<{ records?: CacheIndexRecord[] }>(CACHE_INDEX_PATH, { records: [] }).records?.map((record) => [record.documentId, record]) ?? [],
);
const existingTextByDocument = new Map(
  readJson<{ records?: DocumentTextRecord[] }>(OUTPUT_PATH, { records: [] }).records?.map((record) => [record.documentId, record]) ?? [],
);
const ocrByDocument = new Map(readJson<{ records?: OcrResultRecord[] }>(OCR_RESULTS_PATH, { records: [] }).records?.map((record) => [record.documentId, record]) ?? []);
const quarantinedByDocument = new Map(readJson<{ records: VerificationRecord[] }>(VERIFICATION_PATH, { records: [] }).records
  .filter(row => row.quarantine && ((row.verificationVersion ?? 0) >= 2 || !["unsupported_binary", "probable_error_page"].includes(row.classification)))
  .map(row => [row.documentId, row]));
const sourceHashes = new Map<string, string | null>();
const binaryHashes = new Set<string>();
const eligibleOcrByDocument = new Map<string, ReturnType<typeof readOcrText> & { record?: OcrResultRecord; textHash: string | null }>();

function sourceHashFor(document: SourceDocumentRecord) {
  const cache = cacheByDocument.get(document.id);
  const localPath = cache?.stableLocalPath ?? document.cachedPath ?? document.sourcePath;
  if (!localPath) return null;
  const absolute = path.isAbsolute(localPath) ? localPath : path.join(process.cwd(), localPath);
  if (!sourceHashes.has(absolute)) {
    // Compare OCR against actual current bytes, including manually replaced PDFs.
    let descriptor: number | undefined;
    try {
      descriptor = openSync(absolute, "r");
      const digest = createHash("sha256");
      const chunk = Buffer.allocUnsafe(1024 * 1024);
      let length: number;
      let binary = false;
      while ((length = readSync(descriptor, chunk, 0, chunk.length, null)) > 0) {
        const block = chunk.subarray(0, length);
        binary ||= block.includes(0);
        digest.update(block);
      }
      const hash = digest.digest("hex");
      sourceHashes.set(absolute, hash);
      if (binary) binaryHashes.add(hash);
    }
    catch { sourceHashes.set(absolute, null); }
    finally { if (descriptor !== undefined) closeSync(descriptor); }
  }
  return sourceHashes.get(absolute) ?? null;
}

function blockedReason(document: SourceDocumentRecord, sourceHash: string | null) {
  if (!sourceHash) return null;
  const verification = quarantinedByDocument.get(document.id);
  const cache = cacheByDocument.get(document.id);
  if (verification?.computedHash === sourceHash && verification.contentHash === cache?.contentHash) {
    return `source_quarantined:${verification.classification}`;
  }
  // Some legacy downloads are videos saved as text. Never pass their bytes
  // to the text parser, even if a verification report hasn't been built yet.
  const file = cache?.stableLocalPath ?? document.cachedPath ?? document.sourcePath;
  return file && !pdfSource(file, cache) && binaryHashes.has(sourceHash) ? "unsupported_binary_source" : null;
}

function eligibleOcrFor(document: SourceDocumentRecord) {
  const cached = eligibleOcrByDocument.get(document.id);
  if (cached) return cached;
  const sourceHash = sourceHashFor(document);
  const candidate = ocrByDocument.get(document.id);
  // Legacy unversioned OCR has no proof that it belongs to this revision.
  const record = sourceHash && candidate?.sourceContentHash === sourceHash ? candidate : undefined;
  const sidecar = readOcrText(record?.ocrStatus === "succeeded" ? record : undefined);
  // The same words mapped to different page numbers are a new extraction.
  const textHash = sidecar.pages ? sha256(JSON.stringify([record?.pagesDetected, ...sidecar.pages])) : sidecar.text ? sha256(sidecar.text) : null;
  const result = { record, ...sidecar, textHash };
  eligibleOcrByDocument.set(document.id, result);
  return result;
}

/** Keep one version per page in reading order. Re-appending an OCR pass to
 * the native transcript duplicates agenda items and misplaces late scans. */
function alignPdfPages(native: PdfNativeTextResult | null, ocr: ReturnType<typeof eligibleOcrFor>) {
  const parsed = native?.backend === "poppler" && !native.truncated
    ? popplerPages(native.text, native.pagesDetected) : null;
  const count = parsed?.length ?? ocr.record?.pagesDetected;
  if (!validPageCount(count)) return null;
  const recovered = ocr.record?.pagesDetected === count ? ocr.pages : null;
  if (!parsed && (!recovered || native?.text.trim() && (recovered.size !== count || [...recovered.values()].some(text => !text.trim())))) return null;
  if (ocr.text && !recovered && native?.coverage !== "complete") return null;
  const ocrPagesUsed: number[] = [];
  let hasNative = false;
  const pages = Array.from({ length: count }, (_, index) => {
    const original = cleanText(parsed?.[index] ?? "");
    const scan = cleanText(recovered?.get(index + 1) ?? "");
    if (scan && !substantivePdfPage(original) && (substantivePdfPage(scan) || scan.length > original.length)) {
      ocrPagesUsed.push(index + 1);
      return scan;
    }
    if (original) hasNative = true;
    return original;
  });
  // Retain blank slots, including leading scans, so PDF page n stays page n.
  const combined = pages.join("\n\f\n");
  const text = combined.trim() ? combined.slice(0, MAX_TEXT_CHARS) : "";
  const pdfPageCount = text && combined.length <= MAX_TEXT_CHARS ? count : undefined;
  const pdfPagesToReview = pdfPageCount ? pages.flatMap((page, index) => substantivePdfPage(page) ? [] : [index + 1]) : undefined;
  return { text, complete: pdfPagesToReview?.length === 0, pdfPageCount, pdfPagesToReview,
    ocrPagesUsed: pdfPageCount ? ocrPagesUsed : undefined, usedOcr: ocrPagesUsed.length > 0, hasNative };
}

function hasUsableExistingText(record: DocumentTextRecord | undefined) {
  if (!record) return false;
  if (record.extractionMethod === "failed") return false;
  if (!record.extractedTextPath) return false;
  try {
    const absolute = path.isAbsolute(record.extractedTextPath) ? record.extractedTextPath : path.join(process.cwd(), record.extractedTextPath);
    const bytes = readFileSync(absolute);
    return (!record.extractedTextSha256 || sha256(bytes) === record.extractedTextSha256)
      && bytes.toString("utf8").replace(/\n$/, "").length === record.textLength;
  } catch { return false; }
}

let preferredPdfBackend: ReturnType<typeof preferredNativePdfBackend> | undefined;
function shouldReuseExisting(document: SourceDocumentRecord, forceAll: boolean) {
  if (forceAll) return false;
  const existing = existingTextByDocument.get(document.id);
  if (!hasUsableExistingText(existing)) return false;
  const sourceHash = sourceHashFor(document);
  if (!sourceHash || existing?.sourceContentHash !== sourceHash || blockedReason(document, sourceHash)) return false;
  if ((existing.extractionMethod === "mixed" || ["agenda", "packet"].includes(document.documentType)) && existing.nativeTextEvidenceVersion !== 2) return false;
  const cachedPath = cacheByDocument.get(document.id)?.stableLocalPath ?? document.cachedPath ?? document.sourcePath;
  if (cachedPath && pdfSource(cachedPath, cacheByDocument.get(document.id))) {
    if ((existing.nativeTextCaptureLimit ?? 450_000) !== MAX_TEXT_CHARS) return false;
    preferredPdfBackend ??= preferredNativePdfBackend();
    if ((existing.nativeTextEvaluationVersion ?? existing.nativeTextExtractorVersion) !== NATIVE_PDF_EXTRACTOR_VERSION
      || (existing.nativeTextEvaluationBackend ?? existing.nativeTextExtractor) !== preferredPdfBackend) return false;
    if (existing.nativeTextPath && existing.nativeTextSha256) {
      try { if (sha256(readFileSync(path.resolve(existing.nativeTextPath))) !== existing.nativeTextSha256) return false; }
      catch { return false; }
    }
  }
  const ocr = eligibleOcrFor(document);
  // Source equality alone cannot hide newly completed/improved OCR, even for high-quality caches.
  if (ocr.textHash && ocr.textHash !== existing.ocrTextHash && ocr.textHash !== existing.evaluatedOcrTextHash) return false;
  return true;
}

async function extractDocument(document: SourceDocumentRecord, extractedAt: string): Promise<DocumentTextRecord> {
  const cacheRecord = cacheByDocument.get(document.id);
  const cachedPath = cacheRecord?.stableLocalPath ?? document.cachedPath ?? document.sourcePath;
  const sourceHash = cachedPath && (document.retrievalStatus === "local_cached" || cacheRecord) ? sourceHashFor(document) : null;
  const blocked = blockedReason(document, sourceHash);
  if (!cachedPath || (document.retrievalStatus !== "local_cached" && !cacheRecord) || blocked) {
    return {
      id: `document-text-${document.id}`,
      documentId: document.id,
      meetingId: document.meetingId,
      meetingItemIds: document.meetingItemIds,
      documentType: document.documentType,
      sourceUrl: document.sourceUrl,
      sourcePath: document.sourcePath,
      extractedTextPath: null,
      extractionMethod: "failed",
      extractionQuality: "insufficient",
      textLength: 0,
      confidence: 0,
      sourceSnippet: null,
      ocrAttempted: false,
      ocrAvailable: false,
      failureReason: blocked ?? (document.retrievalStatus === "remote_discovered" ? "remote_document_discovered_not_cached" : "source_document_not_cached"),
      sourceContentHash: sourceHash,
      extractedAt,
    };
  }

  const absolutePath = path.isAbsolute(cachedPath) ? cachedPath : path.join(process.cwd(), cachedPath);
  let text = "";
  let failureReason: string | null = null;
  let native: PdfNativeTextResult | null = null;
  try {
    if (pdfSource(cachedPath, cacheRecord)) {
      native = await extractPdfTextIsolated(absolutePath, { timeoutMs: PDF_TIMEOUT_MS, maxBytes: PDF_MAX_BYTES, maxTextChars: MAX_TEXT_CHARS, workerPath: PDF_WORKER_PATH });
      text = cleanText(native.text);
      failureReason = native.failureReason;
    } else text = cleanText(readFileSync(absolutePath, "utf8"), /\.html?$/i.test(cachedPath) || /text\/html/i.test(cacheRecord?.contentType ?? ""));
  } catch (error) {
    failureReason = error instanceof Error ? error.message : "native_text_extraction_failed";
  }
  const method: ExtractionMethod = text.length >= 120 ? "native_text" : "failed";
  const ocrSidecar = eligibleOcrFor(document);
  const ocr = ocrSidecar.record;
  const conflict = native?.pagesDetected && ocr?.pagesDetected && native.pagesDetected !== ocr.pagesDetected;
  const ocrText = conflict ? "" : ocrSidecar.text;
  const aligned = alignPdfPages(native, conflict ? { text: "", pages: null, missing: false, textHash: null } : ocrSidecar);
  // Older OCR without a page map cannot be spliced into native text. Keep
  // the stronger transcript intact and leave its page provenance unclaimed.
  const usedOcr = aligned?.usedOcr ?? (ocrText.length > text.length && native?.coverage !== "complete");
  const mergedText = aligned?.text ?? (usedOcr ? ocrText : text);
  const mergedMethod: ExtractionMethod = usedOcr ? (aligned?.hasNative ? "mixed" : "ocr_text") : method;
  const incompleteNative = native?.coverage === "partial" || native?.truncated === true || (mergedMethod === "native_text" && aligned?.complete === false);
  const textCompleteness = aligned?.complete ? "complete"
    : aligned || incompleteNative || ocr?.pagesTruncated || ocr?.pagesFailed ? "partial" : "unknown";
  const extractionQuality = mergedMethod === "native_text" && incompleteNative
    ? (text.length >= 300 ? "low" : "insufficient") : qualityFor(mergedText);
  const existing = existingTextByDocument.get(document.id);
  // Keep native bytes separately: OCR of attachments must not taint a readable
  // front agenda, nor may a merged sidecar masquerade as native evidence.
  // Preserve Poppler column positions for title parsing. The merged display
  // sidecar stays normalized; this independent sidecar retains native layout.
  const nativeBody = text.length >= 120 ? `${(native?.text ?? text).replace(/\r\n?/g, "\n").replace(/\f?[ \t\n]*$/, "")}\n` : null;
  const nativeTextSha256 = nativeBody ? createHash("sha256").update(nativeBody).digest("hex") : null;
  const nativeTextPath = nativeTextSha256 ? path.join("data", "generated", "public-meeting-document-text-cache", `${document.id}-native-${nativeTextSha256.slice(0, 24)}.txt`) : null;
  if (nativeTextPath && nativeBody) writeAtomically(path.join(process.cwd(), nativeTextPath), nativeBody);
  const nativeEvidence = nativeBody ? { nativeTextPath, nativeTextSha256, nativeTextEvidenceVersion: 2, nativeTextCaptureLimit: MAX_TEXT_CHARS,
    nativeSidecarCompleteness: native?.coverage === "complete" && !incompleteNative ? "complete" as const : "partial" as const,
    nativeSidecarQuality: qualityFor(text) } : { nativeTextPath: existing?.sourceContentHash === sourceHash ? existing.nativeTextPath : null,
    nativeTextSha256: existing?.sourceContentHash === sourceHash ? existing.nativeTextSha256 : null, nativeTextEvidenceVersion: 2, nativeTextCaptureLimit: MAX_TEXT_CHARS,
    nativeSidecarCompleteness: existing?.sourceContentHash === sourceHash ? existing.nativeSidecarCompleteness : "unknown" as const,
    nativeSidecarQuality: existing?.sourceContentHash === sourceHash ? existing.nativeSidecarQuality : "insufficient" as const };
  const qualityRank = { insufficient: 0, low: 1, medium: 2, high: 3 };
  const realignedSameOcr = !conflict && aligned?.pdfPageCount && ocrSidecar.pages && existing?.ocrTextHash === sha256(ocrText);
  // A failed/partial rerun must not overwrite good text from the same exact source version.
  if (existing && sourceHash && existing.sourceContentHash === sourceHash && hasUsableExistingText(existing)
    && (mergedMethod === "failed" || !realignedSameOcr && (qualityRank[extractionQuality] < qualityRank[existing.extractionQuality]
      || (existing.ocrAvailable && mergedText.length < existing.textLength)))) {
    return { ...existing, meetingId: document.meetingId, meetingItemIds: document.meetingItemIds, documentType: document.documentType,
      ...nativeEvidence,
      sourceUrl: document.sourceUrl, sourcePath: document.sourcePath, evaluatedOcrTextHash: ocrSidecar.textHash ?? existing.evaluatedOcrTextHash,
      nativeTextFailureReason: failureReason,
      // This branch keeps the OLD sidecar. A new complete parse that we do
      // not store cannot prove completeness of those retained bytes. Preserve
      // their prior proof; a known partial result may still downgrade it.
      ...(textCompleteness === "partial" ? { textCompleteness } : {}),
      ...(nativeBody && native?.backend === "poppler" ? { nativePagesDetected: native.pagesDetected, nativePagesWithText: native.pagesWithText } : {}),
      ...(existing.extractionMethod === "native_text" && incompleteNative ? {
        extractionQuality: existing.textLength >= 300 ? "low" as const : "insufficient" as const,
        failureReason: "native_text_incomplete_pages", nativeTextCoverage: "partial" as const,
        nativePagesDetected: native?.pagesDetected, nativePagesWithText: native?.pagesWithText,
      } : {}),
      ...(native?.backend && !native.failureReason ? { nativeTextEvaluationVersion: NATIVE_PDF_EXTRACTOR_VERSION, nativeTextEvaluationBackend: native.backend } : {}) };
  }
  // Immutable content paths keep an interrupted refresh from changing the text referenced by the old ledger.
  const textPath = mergedText.length ? path.join("data", "generated", "public-meeting-document-text-cache", `${document.id}-${createHash("sha256").update(mergedText).digest("hex").slice(0, 24)}.txt`) : null;
  if (textPath) writeAtomically(path.join(process.cwd(), textPath), `${mergedText}\n`);
  const confidence = mergedMethod === "ocr_text" && ocr?.confidence != null ? ocr.confidence : confidenceFor(mergedText, mergedMethod);
  return {
    id: `document-text-${document.id}`,
    documentId: document.id,
    meetingId: document.meetingId,
    meetingItemIds: document.meetingItemIds,
    documentType: document.documentType,
    sourceUrl: document.sourceUrl,
    sourcePath: document.sourcePath,
    extractedTextPath: textPath,
    extractedTextSha256: textPath ? sha256(`${mergedText}\n`) : undefined,
    pdfPageCount: aligned?.pdfPageCount,
    ocrPagesUsed: aligned?.ocrPagesUsed,
    pdfPagesToReview: aligned?.pdfPagesToReview,
    ...nativeEvidence,
    extractionMethod: mergedMethod,
    extractionQuality,
    textLength: mergedText.length,
    confidence: textCompleteness === "partial" ? Math.min(0.6, confidence) : confidence,
    sourceSnippet: mergedText ? summarizeText(mergedText, 700) : null,
    ocrAttempted: Boolean(ocr && ["succeeded", "failed"].includes(ocr.ocrStatus)),
    ocrAvailable: Boolean(ocrText),
    failureReason: mergedMethod === "failed" ? failureReason ?? (ocrSidecar.missing ? "ocr_text_sidecar_missing" : "native_text_too_thin_ocr_unavailable")
      : mergedMethod === "native_text" && incompleteNative ? "native_text_incomplete_pages"
      : textCompleteness === "partial" ? "ocr_text_incomplete_pages" : null,
    extractedAt,
    sourceContentHash: sourceHash,
    ocrTextHash: ocrSidecar.textHash,
    evaluatedOcrTextHash: ocrSidecar.textHash,
    nativeTextFailureReason: failureReason,
    ...(native?.backend ? { nativeTextExtractorVersion: NATIVE_PDF_EXTRACTOR_VERSION, nativeTextExtractor: native.backend,
      nativeTextCoverage: native.coverage ?? "unknown", nativePagesDetected: native.pagesDetected, nativePagesWithText: native.pagesWithText } : {}),
    textCompleteness,
  };
}

async function main() {
  if (!Number.isSafeInteger(MAX_TEXT_CHARS) || MAX_TEXT_CHARS < 1 || MAX_TEXT_CHARS > 5_000_000) throw new Error("Text capture limit must be an integer from 1 to 5000000");
  if (![PDF_TIMEOUT_MS, PDF_MAX_BYTES].every((limit) => Number.isFinite(limit) && limit > 0)) throw new Error("PDF timeout and byte limits must be finite positive numbers");
  if (!(MAX_DOCUMENTS > 0) || (Number.isFinite(MAX_DOCUMENTS) && !Number.isInteger(MAX_DOCUMENTS)) || !(MAX_DURATION_MS > 0)) throw new Error("Extraction batch limits must be positive; document count must be an integer");
  mkdirSync(TEXT_DIR, { recursive: true });
  const startedAt = performance.now();
  const extractedAt = new Date().toISOString();
  const forceAll = process.argv.includes("--all");
  const allDocuments = readJson<{ records?: SourceDocumentRecord[] }>(DOCUMENTS_PATH, { records: [] }).records ?? [];
  const sourceIds = new Set(process.argv.filter((arg) => arg.startsWith("--source=")).flatMap((arg) => arg.slice("--source=".length).split(",")).filter(Boolean));
  const documentIds = new Set(process.argv.filter((arg) => arg.startsWith("--document-id=")).flatMap((arg) => arg.slice("--document-id=".length).split(",")).filter(Boolean));
  const documentTypes = new Set(process.argv.filter((arg) => arg.startsWith("--document-type=")).flatMap((arg) => arg.slice("--document-type=".length).split(",")).filter(Boolean));
  const scoped = sourceIds.size > 0 || documentIds.size > 0 || documentTypes.size > 0;
  const documents = allDocuments.filter((document) => (!sourceIds.size || sourceIds.has(document.organizationId ?? "")) && (!documentIds.size || documentIds.has(document.id)) && (!documentTypes.size || documentTypes.has(document.documentType)));
  if (scoped && !documents.length) throw new Error(`No source documents match the provided source/document/type filters`);
  const selectedDocumentIds = new Set(documents.map((document) => document.id));
  // Retain deferred evidence exactly as it was. New work replaces one record at a
  // time; a bounded pass must never publish a ledger containing only its batch.
  const recordsByDocument = new Map([...existingTextByDocument.entries()].filter(([id]) => scoped || selectedDocumentIds.has(id)));
  const updatedDocumentIds = new Set<string>();
  const cached = (document: SourceDocumentRecord) => Boolean(cacheByDocument.has(document.id) || (document.retrievalStatus === "local_cached" && (document.cachedPath || document.sourcePath)));
  const lastAttempt = (document: SourceDocumentRecord) => {
    const record = existingTextByDocument.get(document.id);
    return Date.parse(record?.lastAttemptAt ?? record?.extractedAt ?? "") || 0;
  };
  const today = civicEventDay(new Date())!;
  const horizon = civicEventDay(new Date(Date.now() + 45 * 86400_000))!;
  const upcomingIds = new Set(readJson<Array<{ id: string; meeting_date?: string }>>(path.join(GENERATED_DIR, "public-meetings.json"), []).filter(meeting => {
    const day = meeting.meeting_date ? civicEventDay(meeting.meeting_date) : null;
    return day && day >= today && day <= horizon;
  }).map(meeting => meeting.id));
  const upcomingAgenda = (document: SourceDocumentRecord) => upcomingIds.has(document.meetingId) && ["agenda", "packet"].includes(document.documentType);
  // A just-completed scan is newer than its native attempt. Apply it this
  // pass, before a large historical backlog consumes the extraction quota.
  const newEvidence = new Set(documents.filter(document => {
    const ocr = ocrByDocument.get(document.id);
    const hash = cacheByDocument.get(document.id)?.contentHash ?? document.contentHash;
    const prior = existingTextByDocument.get(document.id);
    return hash && (prior?.sourceContentHash && prior.sourceContentHash !== hash
      || (ocr?.sourceContentHash === hash && ocr.ocrStatus === "succeeded" && Date.parse(ocr.processedAt ?? "") > lastAttempt(document)));
  }).map(document => document.id));
  documents.sort((a, b) => Number(cached(b)) - Number(cached(a)) || Number(upcomingAgenda(b)) - Number(upcomingAgenda(a))
    || Number(newEvidence.has(b.id)) - Number(newEvidence.has(a.id)) || lastAttempt(a) - lastAttempt(b)
    || Number(b.documentType === "minutes") - Number(a.documentType === "minutes") || a.id.localeCompare(b.id));
  let reused = 0;
  let extracted = 0;
  let scanned = 0;
  let budgetReached = false;
  for (const [index, document] of documents.entries()) {
    if (performance.now() - startedAt >= MAX_DURATION_MS) { budgetReached = true; break; }
    scanned += 1;
    if (shouldReuseExisting(document, forceAll)) {
      const existing = existingTextByDocument.get(document.id);
      if (existing) {
        recordsByDocument.set(document.id, { ...existing, meetingId: document.meetingId, meetingItemIds: document.meetingItemIds, documentType: document.documentType, sourceUrl: document.sourceUrl, sourcePath: document.sourcePath });
        updatedDocumentIds.add(document.id);
        reused += 1;
        continue;
      }
    }
    if (extracted >= MAX_DOCUMENTS) continue;
    const attemptAt = new Date().toISOString();
    recordsByDocument.set(document.id, { ...await extractDocument(document, attemptAt), lastAttemptAt: attemptAt });
    updatedDocumentIds.add(document.id);
    extracted += 1;
    // A killed process can lose at most the in-flight batch, not an entire
    // archive pass. Immutable sidecars remain safe for the previous ledger.
    if (extracted % 20 === 0) persist(false);
    if ((index + 1) % 100 === 0) console.log(`Document text extraction progress: ${index + 1}/${documents.length} scanned, ${reused} reused, ${extracted} processed`);
  }
  // A bounded pass may discover more documents than it can attempt. Preserve
  // explicit queue state for those new rows instead of making their absence
  // indistinguishable from ledger corruption. No attempt time or text is invented.
  for (const document of documents) if (!recordsByDocument.has(document.id)) {
    recordsByDocument.set(document.id, {
      id: `document-text-${document.id}`, documentId: document.id, meetingId: document.meetingId,
      meetingItemIds: document.meetingItemIds, documentType: document.documentType, sourceUrl: document.sourceUrl,
      sourcePath: document.sourcePath, extractedTextPath: null, extractionMethod: "failed", extractionQuality: "insufficient",
      textLength: 0, confidence: 0, sourceSnippet: null, ocrAttempted: false, ocrAvailable: false,
      failureReason: "extraction_budget_deferred", extractedAt: null, textCompleteness: "unknown",
    });
  }
  const audit = persist(true);
  console.log(`Processed ${extracted}/${documents.length} selected documents, reused ${reused}, deferred ${audit.totals.documentsDeferred}; retained ${recordsByDocument.size} text ledger records at ${OUTPUT_PATH}`);
  console.log(JSON.stringify(audit.totals, null, 2));

  function persist(completed: boolean) {
    const records = [...recordsByDocument.values()];
    const audit = {
      generatedAt: extractedAt,
      scope: { sourceIds: [...sourceIds], documentIds: [...documentIds], documentTypes: [...documentTypes], documentsSelected: documents.length, pdfTimeoutMs: PDF_TIMEOUT_MS, pdfMaxBytes: PDF_MAX_BYTES, maxDocuments: Number.isFinite(MAX_DOCUMENTS) ? MAX_DOCUMENTS : null, maxDurationMs: Number.isFinite(MAX_DURATION_MS) ? MAX_DURATION_MS : null, completed, budgetReached },
      totals: {
        documentsScanned: scanned,
        documentsDeferred: documents.length - updatedDocumentIds.size,
        documentsInLedger: records.length,
        reusedExistingText: reused,
        documentsProcessed: extracted,
        textExtracted: records.filter((record) => record.extractionMethod !== "failed").length,
        nativeText: records.filter((record) => record.extractionMethod === "native_text").length,
        ocrText: records.filter((record) => record.extractionMethod === "ocr_text" || record.extractionMethod === "mixed").length,
        mixedText: records.filter((record) => record.extractionMethod === "mixed").length,
        failed: records.filter((record) => record.extractionMethod === "failed").length,
        highQuality: records.filter((record) => record.extractionQuality === "high").length,
        mediumQuality: records.filter((record) => record.extractionQuality === "medium").length,
        lowQuality: records.filter((record) => record.extractionQuality === "low").length,
        insufficient: records.filter((record) => record.extractionQuality === "insufficient").length,
      },
      failureReasons: records.reduce<Record<string, number>>((counts, record) => {
        if (record.failureReason) counts[record.failureReason] = (counts[record.failureReason] ?? 0) + 1;
        return counts;
      }, {}),
      nativeTextFailureReasons: records.reduce<Record<string, number>>((counts, record) => {
        if (record.nativeTextFailureReason) counts[record.nativeTextFailureReason] = (counts[record.nativeTextFailureReason] ?? 0) + 1;
        return counts;
      }, {}),
    };
    const cacheIndex = readJson<{ generatedAt?: string; cacheRoot?: string; records?: Array<CacheIndexRecord & { extractionStatus?: string; ocrStatus?: string }> }>(CACHE_INDEX_PATH, { records: [] });
    if (cacheIndex.records?.length) {
      const textByDocument = new Map(records.map((record) => [record.documentId, record]));
      const updatedCache = cacheIndex.records.map((record) => {
        if (!updatedDocumentIds.has(record.documentId)) return record;
        const text = textByDocument.get(record.documentId);
        if (!text) return record;
        return {
          ...record,
          extractionStatus: text.extractionMethod === "failed" ? "failed" : "extracted",
          ocrStatus: !pdfSource(record.stableLocalPath, record) ? "not_required"
            : text.extractionMethod === "failed" || text.textCompleteness === "partial" || text.extractionQuality === "insufficient"
              ? "required" : text.ocrAvailable ? "succeeded" : "not_required",
        };
      });
      writeAtomically(CACHE_INDEX_PATH, `${JSON.stringify({ ...cacheIndex, generatedAt: cacheIndex.generatedAt ?? extractedAt, records: updatedCache }, null, 2)}\n`);
    }
    writeAtomically(OUTPUT_PATH, `${JSON.stringify({ generatedAt: extractedAt, records, audit }, null, 2)}\n`);
    return audit;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
