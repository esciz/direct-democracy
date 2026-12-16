import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { readBoundedDocumentBody, retryAfterDate, validatedDocumentType } from "@/lib/public-meetings/document-download";
import { documentRefreshDue, recordDocumentAttempt, selectDocumentRefreshBatch, type DocumentRefreshState } from "@/lib/public-meetings/lifecycle";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const CACHE_DIR = path.join(GENERATED_DIR, "public-meeting-document-cache");
const INDEX_PATH = path.join(GENERATED_DIR, "public-meeting-document-cache-index.json");
const RUN_PATH = path.join(GENERATED_DIR, "dataops-retrieval-run.json");
const CHANGE_LOG_PATH = path.join(GENERATED_DIR, "dataops-change-log.json");
const DEFAULT_LIMIT = 25;
const REFRESH_STATE_PATH = path.join(GENERATED_DIR, "public-meeting-document-refresh-state.json");

type SourceDocument = {
  id: string;
  meetingId: string;
  meetingItemIds?: string[];
  organizationId: string | null;
  jurisdiction: string | null;
  documentType: string;
  sourceUrl: string | null;
  sourcePath: string | null;
  sourceHost: string | null;
  sourcePlatform: string;
  cachedPath: string | null;
  contentHash: string | null;
  sizeBytes: number | null;
  retrievalStatus: string;
  priorityBody: boolean;
};

type CacheVersion = {
  sourceVersion: number;
  contentHash: string;
  previousHash: string | null;
  localPath: string;
  contentType: string | null;
  fileSize: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string | null;
  retrievalAttemptCount: number;
  lastSuccessfulRetrievalAt: string;
  retrievalStatus: "downloaded" | "cached" | "unchanged" | "changed";
};

type CacheRecord = {
  etag?: string | null;
  lastModified?: string | null;
  documentId: string;
  meetingId: string;
  meetingItemIds: string[];
  organizationId: string | null;
  jurisdiction: string | null;
  documentType: string;
  sourceUrl: string | null;
  sourcePath: string | null;
  sourceHost: string | null;
  sourcePlatform: string;
  stableLocalPath: string;
  contentHash: string;
  contentType: string | null;
  fileSize: number;
  retrievalTimestamp: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string | null;
  sourceVersion: number;
  previousHash: string | null;
  retrievalAttemptCount: number;
  lastSuccessfulRetrievalAt: string;
  extractionStatus: "pending" | "extracted" | "failed";
  ocrStatus: "not_checked" | "not_required" | "required" | "succeeded" | "failed" | "engine_unavailable";
  versions: CacheVersion[];
};

type RetrievalAttempt = {
  documentId: string;
  sourceUrl: string | null;
  previousHash: string | null;
  currentHash: string | null;
  status:
    | "attempted"
    | "downloaded"
    | "newly_cached"
    | "cached"
    | "unchanged"
    | "updated_content"
    | "metadata_only_change"
    | "superseded"
    | "failed"
    | "unavailable"
    | "blocked_by_network"
    | "security_rejected"
    | "skipped";
  localPath: string | null;
  contentType: string | null;
  fileSize: number | null;
  failureReason: string | null;
  notModified?: boolean;
  retryHost?: string;
  retryAfter?: string;
};

type SourceWaitDecision = {
  agendaItemId: string;
  meetingDate: string | null;
  nextAction: string;
  sourceRecoveryStatus?: string;
};

function readJson<T>(fileNameOrPath: string, fallback: T): T {
  const filePath = path.isAbsolute(fileNameOrPath) ? fileNameOrPath : path.join(GENERATED_DIR, fileNameOrPath);
  if (!existsSync(filePath)) return fallback;
  // A malformed checkpoint must never be silently replaced by an empty index.
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

function writeAtomic(filePath: string, value: Buffer | string) {
  const temp = `${filePath}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, value);
    renameSync(temp, filePath);
  } finally {
    rmSync(temp, { force: true });
  }
}

function hashBuffer(value: Buffer | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/https?:\/\//g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function extensionFor(document: SourceDocument, contentType: string | null) {
  const source = `${document.sourceUrl ?? ""} ${document.sourcePath ?? ""}`.toLowerCase();
  if (source.includes(".pdf") || contentType?.includes("pdf")) return ".pdf";
  if (source.includes(".json") || contentType?.includes("json")) return ".json";
  if (source.includes(".xml") || contentType?.includes("xml")) return ".xml";
  if (source.includes(".txt") || contentType?.includes("text/plain")) return ".txt";
  return ".html";
}

function absoluteLocalPath(value: string) {
  return path.isAbsolute(value) ? value : path.join(process.cwd(), value);
}

function relativeToWorkspace(value: string) {
  return path.relative(process.cwd(), value);
}

function existingLocalPayload(document: SourceDocument) {
  const local = document.cachedPath ?? document.sourcePath;
  if (!local) return null;
  const absolutePath = absoluteLocalPath(local);
  if (!existsSync(absolutePath)) return null;
  const buffer = readFileSync(absolutePath);
  const stat = statSync(absolutePath);
  return {
    buffer,
    localPath: local,
    contentType: /\.pdf$/i.test(local) ? "application/pdf" : /\.txt$/i.test(local) ? "text/plain" : "text/html",
    fileSize: stat.size,
    contentHash: hashBuffer(buffer),
  };
}

function upsertCacheRecord(input: {
  previous: CacheRecord | undefined;
  document: SourceDocument;
  localPath: string;
  contentHash: string;
  contentType: string | null;
  fileSize: number;
  now: string;
  attemptIncrement: number;
  statusHint: "downloaded" | "cached";
}): CacheRecord {
  const previous = input.previous;
  const changed = Boolean(previous && previous.contentHash !== input.contentHash);
  const unchanged = previous?.contentHash === input.contentHash;
  // An unchanged check must not make this version its own predecessor.
  const previousHash = (changed ? previous?.contentHash : previous?.previousHash) ?? null;
  const sourceVersion = (previous?.sourceVersion ?? 1) + Number(changed);
  const firstSeenAt = previous?.firstSeenAt ?? input.now;
  const lastChangedAt = changed ? input.now : previous?.lastChangedAt ?? (previous ? null : input.now);
  const retrievalStatus: CacheVersion["retrievalStatus"] = previous
    ? changed
      ? "changed"
      : unchanged
        ? "unchanged"
        : input.statusHint
    : input.statusHint;
  const version: CacheVersion = {
    sourceVersion,
    contentHash: input.contentHash,
    previousHash,
    localPath: input.localPath,
    contentType: input.contentType,
    fileSize: input.fileSize,
    firstSeenAt: changed ? input.now : previous?.versions?.find(row => row.sourceVersion === sourceVersion)?.firstSeenAt ?? firstSeenAt,
    lastSeenAt: input.now,
    lastChangedAt,
    retrievalAttemptCount: (previous?.retrievalAttemptCount ?? 0) + input.attemptIncrement,
    lastSuccessfulRetrievalAt: input.attemptIncrement > 0 ? input.now : previous?.lastSuccessfulRetrievalAt ?? input.now,
    retrievalStatus,
  };
  // Restoring A after a revision B is a third observation, even if bytes are reused.
  const versions = previous?.versions?.some((item) => item.sourceVersion === sourceVersion)
    ? previous.versions.map((item) => (item.sourceVersion === sourceVersion ? version : item))
    : [...(previous?.versions ?? []), version];
  return {
    documentId: input.document.id,
    meetingId: input.document.meetingId,
    meetingItemIds: input.document.meetingItemIds ?? [],
    organizationId: input.document.organizationId,
    jurisdiction: input.document.jurisdiction,
    documentType: input.document.documentType,
    sourceUrl: input.document.sourceUrl,
    sourcePath: input.document.sourcePath,
    sourceHost: input.document.sourceHost,
    sourcePlatform: input.document.sourcePlatform,
    stableLocalPath: input.localPath,
    contentHash: input.contentHash,
    contentType: input.contentType,
    fileSize: input.fileSize,
    retrievalTimestamp: input.attemptIncrement > 0 ? input.now : previous?.retrievalTimestamp ?? input.now,
    firstSeenAt,
    lastSeenAt: input.now,
    lastChangedAt,
    sourceVersion,
    previousHash,
    retrievalAttemptCount: (previous?.retrievalAttemptCount ?? 0) + input.attemptIncrement,
    lastSuccessfulRetrievalAt: input.attemptIncrement > 0 ? input.now : previous?.lastSuccessfulRetrievalAt ?? input.now,
    extractionStatus: changed ? "pending" : previous?.extractionStatus ?? "pending",
    ocrStatus: changed ? "not_checked" : previous?.ocrStatus ?? "not_checked",
    versions,
  };
}

function argValue(name: string) {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
}

function isPrivateHostname(hostname: string) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "");
  if (lower === "localhost" || lower.endsWith(".localhost")) return true;
  const ipVersion = net.isIP(lower);
  if (!ipVersion) return false;
  if (ipVersion === 4) {
    const parts = lower.split(".").map(Number);
    return parts[0] === 10 || parts[0] === 127 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 169 && parts[1] === 254) || parts[0] === 0;
  }
  return lower === "::" || lower === "::1" || lower.startsWith("::ffff:") || lower.startsWith("fc") || lower.startsWith("fd") || /^fe[89ab]/.test(lower);
}

function validatePublicHttpUrl(value: string) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false as const, reason: "invalid_url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { ok: false as const, reason: "unsupported_protocol" };
  if (parsed.username || parsed.password) return { ok: false as const, reason: "credentials_in_url_rejected" };
  if (isPrivateHostname(parsed.hostname)) return { ok: false as const, reason: "private_or_loopback_host_rejected" };
  return { ok: true as const, url: parsed };
}

async function fetchWithTimeout(url: string, maxRedirects: number, userAgent: string, signal: AbortSignal, validators: Record<string, string>) {
  let currentUrl = url;
  for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
    const validation = validatePublicHttpUrl(currentUrl);
    if (!validation.ok) throw new Error(`security_rejected:${validation.reason}`);
    const response = await fetch(currentUrl, {
      signal,
      redirect: "manual",
      headers: { "User-Agent": userAgent, Accept: "application/pdf,text/html,text/plain,application/json,*/*;q=0.8", ...(redirect === 0 ? validators : {}) },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) return response;
      void response.body?.cancel().catch(() => undefined);
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return response;
  }
  throw new Error("redirect_loop_or_limit_exceeded");
}

function sourceWaitFilters() {
  if (!process.argv.includes("--source-wait-only")) return null;
  const queue = readJson<{ records?: SourceWaitDecision[]; priorityQueue?: SourceWaitDecision[] }>("decision-review-queue.json", { records: [], priorityQueue: [] });
  const agendaItemIds = new Set<string>();
  for (const item of queue.records?.length ? queue.records : queue.priorityQueue ?? []) {
    if (item.nextAction !== "await_minutes_or_result_source") continue;
    agendaItemIds.add(item.agendaItemId);
  }
  return { agendaItemIds };
}

function matchesSourceWait(document: SourceDocument, sourceWait: ReturnType<typeof sourceWaitFilters>) {
  if (!sourceWait) return true;
  return (document.meetingItemIds ?? []).some((itemId) => sourceWait.agendaItemIds.has(itemId));
}

function matchesFilters(document: SourceDocument, filters: { sources: string[]; meetingIds: string[]; documentIds: string[]; jurisdiction: string | null; host: string | null; documentType: string | null; priorityOnly: boolean; retryOnly: boolean }, previous: CacheRecord | undefined, sourceWait: ReturnType<typeof sourceWaitFilters>) {
  if (filters.sources.length && (!document.organizationId || !filters.sources.includes(document.organizationId))) return false;
  if (filters.meetingIds.length && !filters.meetingIds.includes(document.meetingId)) return false;
  if (filters.documentIds.length && !filters.documentIds.includes(document.id)) return false;
  if (filters.jurisdiction && document.jurisdiction !== filters.jurisdiction) return false;
  if (filters.host && document.sourceHost !== filters.host) return false;
  if (filters.documentType && document.documentType !== filters.documentType) return false;
  if (filters.priorityOnly && !document.priorityBody) return false;
  if (filters.retryOnly && previous) return false;
  if (!matchesSourceWait(document, sourceWait)) return false;
  return true;
}

async function fetchDocument(url: string, timeoutMs: number, maxRedirects: number, userAgent: string, maxBytes: number, validators: Record<string, string>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchWithTimeout(url, maxRedirects, userAgent, controller.signal, validators);
    if (!response.ok || response.status === 206) {
      void response.body?.cancel().catch(() => undefined);
      return { response, bytes: Buffer.alloc(0) };
    }
    const bytes = await readBoundedDocumentBody(response, maxBytes, controller.signal);
    return { response, bytes };
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function main() {
  const now = new Date().toISOString();
  const limit = Number(argValue("limit") ?? DEFAULT_LIMIT);
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error("invalid_download_limit");
  const timeoutMs = Number(argValue("timeout-ms") ?? process.env.DATAOPS_RETRIEVAL_TIMEOUT_MS ?? 10_000);
  const maxBytes = Number(argValue("max-bytes") ?? process.env.DATAOPS_MAX_DOWNLOAD_BYTES ?? 50_000_000);
  const maxRedirects = Number(argValue("max-redirects") ?? process.env.DATAOPS_MAX_REDIRECTS ?? 5);
  const userAgent = argValue("user-agent") ?? process.env.DATAOPS_USER_AGENT ?? "DirectDemocracyDataOps/0.1 (+https://directdemocracy.local)";
  const filters = {
    sources: process.argv.filter((arg) => arg.startsWith("--source=")).flatMap((arg) => arg.slice(9).split(",")).filter(Boolean),
    meetingIds: process.argv.filter(arg => arg.startsWith("--meeting-id=")).flatMap(arg => arg.slice("--meeting-id=".length).split(",")).filter(Boolean),
    documentIds: process.argv.filter(arg => arg.startsWith("--document-id=")).flatMap(arg => arg.slice("--document-id=".length).split(",")).filter(Boolean),
    jurisdiction: argValue("jurisdiction") ?? null,
    host: argValue("host") ?? null,
    documentType: argValue("document-type") ?? null,
    priorityOnly: process.argv.includes("--priority-only"),
    retryOnly: process.argv.includes("--retry-only"),
  };
  const sourceWait = sourceWaitFilters();
  const forceRefresh = process.argv.includes("--force-refresh");
  mkdirSync(CACHE_DIR, { recursive: true });

  const discovery = readJson<{ records: SourceDocument[]; newLinkedDocumentIds?: string[] }>("public-meeting-source-documents.json", { records: [] });
  const documents = discovery.records;
  const preferred = new Set(process.argv.includes("--prefer-new-links") ? discovery.newLinkedDocumentIds : []);
  // Minutes, primary documents and linked attachments run separately. Keep one
  // ledger for a pipeline invocation, without retrying the same document twice.
  const runId = process.env.DATAOPS_PIPELINE_RUN_ID || `retrieval-${now}`;
  const lastRun = readJson<{ runId?: string; attempts?: RetrievalAttempt[]; batches?: unknown[] }>(RUN_PATH, {});
  const priorAttempts = lastRun.runId === runId ? lastRun.attempts ?? [] : [];
  const alreadyAttempted = new Set(priorAttempts.map(row => row.documentId));
  const quarantined = new Map(readJson<{ records: Array<{ documentId: string; contentHash: string }> }>("public-meeting-cache-quarantine.json", { records: [] }).records.map(row => [row.documentId, row.contentHash]));
  const previousIndex = readJson<{ records: CacheRecord[] }>(INDEX_PATH, { records: [] }).records;
  // Older unchanged checks assigned the current hash to its own predecessor.
  // Correct only self-references. Never infer a revision that isn't in the ledger.
  for (const record of previousIndex) {
    if (record.contentHash !== record.previousHash) continue;
    const predecessor = record.versions?.find(row => row.sourceVersion === record.sourceVersion - 1);
    record.previousHash = predecessor?.contentHash ?? null;
    const current = record.versions?.find(row => row.sourceVersion === record.sourceVersion);
    if (current && current.previousHash === current.contentHash) current.previousHash = record.previousHash;
  }
  const previousByDocument = new Map(previousIndex.map((record) => [record.documentId, record]));
  const recordsByDocument = new Map(previousByDocument);
  const batchAttempts: RetrievalAttempt[] = [];
  const refreshRecords = readJson<{ records: DocumentRefreshState[] }>(REFRESH_STATE_PATH, { records: [] }).records;
  const refreshState = new Map(refreshRecords.map((row) => [row.documentId, row]));
  const hostHold = new Map<string, number>();
  for (const row of refreshRecords) {
    if (row.retryHost && row.retryAfter && Date.parse(row.retryAfter) > Date.now()) {
      hostHold.set(row.retryHost, Math.max(hostHold.get(row.retryHost) ?? 0, Date.parse(row.retryAfter)));
    }
  }
  const meetingDates = new Map(readJson<Array<{ id: string; meeting_date: string | null }>>("public-meetings.json", []).map((meeting) => [meeting.id, meeting.meeting_date]));

  for (const document of documents) {
    const previous = recordsByDocument.get(document.id);
    // Discovery already hashed the local source. The cache verification stage
    // rechecks every indexed byte once, not once per retrieval batch.
    if (previous && document.cachedPath === previous.stableLocalPath && document.contentHash === previous.contentHash) continue;
    const localPayload = existingLocalPayload(document);
    if (!localPayload) continue;
    // A manually saved original must not roll back a newer network-fetched cache version.
    if (previous && existsSync(absoluteLocalPath(previous.stableLocalPath)) && (previous.contentHash === localPayload.contentHash || (previous.stableLocalPath !== localPayload.localPath && previous.retrievalAttemptCount > 0))) continue;
    const record = upsertCacheRecord({
      previous,
      document,
      localPath: localPayload.localPath,
      contentHash: localPayload.contentHash,
      contentType: localPayload.contentType,
      fileSize: localPayload.fileSize,
      now,
      attemptIncrement: 0,
      statusHint: "cached",
    });
    recordsByDocument.set(document.id, record);
  }

  const currentDocumentIds = new Set(documents.map((document) => document.id));
  const prunedOrphanedHashMismatches: string[] = [];
  for (const previous of previousIndex) {
    if (currentDocumentIds.has(previous.documentId) || !previous.stableLocalPath || !previous.contentHash) {
      continue;
    }

    const absolutePath = absoluteLocalPath(previous.stableLocalPath);
    if (!existsSync(absolutePath)) {
      continue;
    }

    const currentHash = hashBuffer(readFileSync(absolutePath));
    if (currentHash !== previous.contentHash) {
      recordsByDocument.delete(previous.documentId);
      prunedOrphanedHashMismatches.push(previous.documentId);
    }
  }

  let deferredByServer = 0;
  const dueDocuments = documents.filter((document) => {
    if (!document.sourceUrl || alreadyAttempted.has(document.id)) return false;
    const previous = previousByDocument.get(document.id);
    const local = previous?.stableLocalPath ?? document.cachedPath ?? document.sourcePath;
    const file = local ? statSync(absoluteLocalPath(local), { throwIfNoEntry: false }) : undefined;
    const hasUsableCache = file?.isFile() && file.size > 0 && (!previous || (
      (!previous.fileSize || file.size === previous.fileSize) && quarantined.get(document.id) !== previous.contentHash
    ));
    if (!matchesFilters(document, filters, hasUsableCache ? previous : undefined, sourceWait)) return false;
    const state = refreshState.get(document.id);
    // Cache metadata is not evidence when its file is gone. Recover it immediately,
    // including --retry-only, while still honoring backoff after an actual failed retry.
    const recover = previous && !hasUsableCache && (!state || state.consecutiveFailures === 0);
    if (!recover && !documentRefreshDue({ state, lastSuccessfulRetrievalAt: hasUsableCache ? previous?.lastSuccessfulRetrievalAt : undefined,
      documentType: document.documentType, meetingDate: meetingDates.get(document.meetingId) ?? null, now: new Date(now), force: forceRefresh })) return false;
    if (document.sourceHost && (hostHold.get(document.sourceHost) ?? 0) > Date.now()) {
      deferredByServer++;
      return false;
    }
    return true;
  });
  const select = (rows: SourceDocument[], count: number) => selectDocumentRefreshBatch(rows, refreshState, meetingDates, count, new Date(now));
  const candidates = preferred.size ? select(dueDocuments.filter(document => preferred.has(document.id)), limit) : [];
  if (candidates.length < limit) candidates.push(...select(dueDocuments.filter(document => !preferred.has(document.id)), limit - candidates.length));

  for (const document of candidates) {
    const previous = recordsByDocument.get(document.id);
    const attemptBase = {
      documentId: document.id,
      sourceUrl: document.sourceUrl,
      previousHash: previous?.contentHash ?? null,
    };
    try {
      const validation = validatePublicHttpUrl(document.sourceUrl!);
      if (!validation.ok) {
        batchAttempts.push({ ...attemptBase, currentHash: null, status: "security_rejected", localPath: null, contentType: null, fileSize: null, failureReason: validation.reason });
        continue;
      }
      if ((hostHold.get(validation.url.hostname) ?? 0) > Date.now()) {
        deferredByServer++;
        continue;
      }
      const validators: Record<string, string> = {};
      if (!forceRefresh && previous && previous.sourceUrl === document.sourceUrl && (previous.etag || previous.lastModified)
        && quarantined.get(document.id) !== previous.contentHash && previous.fileSize <= maxBytes) {
        const cached = absoluteLocalPath(previous.stableLocalPath);
        const file = statSync(cached, { throwIfNoEntry: false });
        if (file?.isFile() && file.size === previous.fileSize && hashBuffer(readFileSync(cached)) === previous.contentHash) {
          if (previous.etag) validators["If-None-Match"] = previous.etag;
          else if (previous.lastModified) validators["If-Modified-Since"] = previous.lastModified;
        }
      }
      const { response, bytes } = await fetchDocument(document.sourceUrl!, timeoutMs, maxRedirects, userAgent, maxBytes, validators);
      if (response.status === 304 && previous && Object.keys(validators).length && (!response.url || response.url === validation.url.href)) {
        const { stableLocalPath: localPath, contentHash, contentType, fileSize } = previous;
        const record = upsertCacheRecord({ previous, document, localPath, contentHash, contentType, fileSize, now, attemptIncrement: 1, statusHint: "downloaded" });
        record.etag = response.headers.get("etag") ?? previous.etag;
        record.lastModified = response.headers.get("last-modified") ?? previous.lastModified;
        recordsByDocument.set(document.id, record);
        batchAttempts.push({ ...attemptBase, currentHash: contentHash, status: "unchanged", localPath, contentType, fileSize, failureReason: null, notModified: true });
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        batchAttempts.push({ ...attemptBase, currentHash: null, status: "unavailable", localPath: null, contentType: null, fileSize: null, failureReason: `HTTP ${response.status}` });
        continue;
      }
      if (!response.ok || response.status === 206) {
        const retryAfter = retryAfterDate(response);
        const retryHost = retryAfter ? validation.url.hostname : undefined;
        if (retryHost && retryAfter) hostHold.set(retryHost, Date.parse(retryAfter));
        batchAttempts.push({ ...attemptBase, currentHash: null, status: "failed", localPath: null, contentType: response.headers.get("content-type"), fileSize: null, failureReason: `HTTP ${response.status}`, retryAfter, retryHost });
        continue;
      }
      if (!bytes.length) {
        batchAttempts.push({ ...attemptBase, currentHash: null, status: "failed", localPath: null, contentType: response.headers.get("content-type"), fileSize: 0, failureReason: "empty_response_body" });
        continue;
      }
      const contentType = validatedDocumentType(bytes, document.sourceUrl!, response.headers.get("content-type"), previous?.contentType);
      const currentHash = hashBuffer(bytes);
      const ext = extensionFor(document, contentType);
      const sourceSlug = slugify(document.sourceUrl! || document.id) || document.id;
      const documentDir = path.join(CACHE_DIR, sourceSlug);
      mkdirSync(documentDir, { recursive: true });
      const absolutePath = path.join(documentDir, `${currentHash}${ext}`);
      // A prior crash or incomplete restore can leave a corrupt file under the
      // correct digest. Atomically repair it instead of trusting its filename.
      if (!existsSync(absolutePath) || statSync(absolutePath).size !== bytes.length || hashBuffer(readFileSync(absolutePath)) !== currentHash) writeAtomic(absolutePath, bytes);
      const localPath = relativeToWorkspace(absolutePath);
      const record = upsertCacheRecord({
        previous,
        document,
        localPath,
        contentHash: currentHash,
        contentType,
        fileSize: bytes.length,
        now,
        attemptIncrement: 1,
        statusHint: "downloaded",
      });
      if (!response.url || response.url === validation.url.href) {
        record.etag = response.headers.get("etag");
        record.lastModified = response.headers.get("last-modified");
      }
      recordsByDocument.set(document.id, record);
      const status = previous?.contentHash === currentHash ? "unchanged" : previous ? "updated_content" : "newly_cached";
      batchAttempts.push({ ...attemptBase, currentHash, status, localPath, contentType, fileSize: bytes.length, failureReason: null });
    } catch (error) {
      const message = error instanceof Error ? error.message : "fetch_failed";
      if (message.startsWith("security_rejected:")) {
        batchAttempts.push({ ...attemptBase, currentHash: null, status: "security_rejected", localPath: null, contentType: null, fileSize: null, failureReason: message.replace("security_rejected:", "") });
        continue;
      }
      const blocked = /fetch failed|ENOTFOUND|ECONNREFUSED|network|abort|operation not permitted|not permitted/i.test(message);
      batchAttempts.push({ ...attemptBase, currentHash: null, status: blocked ? "blocked_by_network" : "failed", localPath: null, contentType: null, fileSize: null, failureReason: message });
    }
  }

  for (const attempt of batchAttempts) {
    const document = candidates.find((candidate) => candidate.id === attempt.documentId)!;
    const state = recordDocumentAttempt({ documentId: attempt.documentId, sourceId: document.organizationId ?? document.sourceHost ?? document.id, status: attempt.status,
      documentType: document.documentType, meetingDate: meetingDates.get(document.meetingId) ?? null,
      failureReason: attempt.failureReason, previous: refreshState.get(attempt.documentId), now: new Date(now) });
    if (attempt.retryAfter) {
      state.retryHost = attempt.retryHost;
      state.retryAfter = attempt.retryAfter;
      if (attempt.retryAfter > state.nextAttemptAt) state.nextAttemptAt = attempt.retryAfter;
    }
    refreshState.set(attempt.documentId, state);
  }
  const attempts = [...priorAttempts, ...batchAttempts];
  const batchFilters = { ...filters, forceRefresh, preferNewLinks: process.argv.includes("--prefer-new-links"), sourceWaitOnly: Boolean(sourceWait), sourceWaitAgendaItems: sourceWait?.agendaItemIds.size ?? 0 };
  const batches = [
    ...(lastRun.runId === runId ? lastRun.batches ?? [] : []),
    { startedAt: now, limit, filters: batchFilters, attempts: batchAttempts.length, dueDocuments: dueDocuments.length, deferredByServer, selectedNewLinks: candidates.filter(row => preferred.has(row.id)).length },
  ];

  const records = [...recordsByDocument.values()].sort((left, right) => left.documentId.localeCompare(right.documentId));
  const changedRecords = records.filter((record) => {
    const previous = previousByDocument.get(record.documentId);
    return Boolean(previous && previous.contentHash !== record.contentHash);
  });
  const audit = {
    generatedAt: now,
    totals: {
      documentsKnown: documents.length,
      cacheRecords: records.length,
      retrievalCandidates: priorAttempts.length + candidates.length,
      dueDocuments: priorAttempts.length + dueDocuments.length,
      deferredByBudget: Math.max(0, dueDocuments.length - candidates.length),
      deferredByServer,
      refreshSources: new Set(attempts.map(row => refreshState.get(row.documentId)?.sourceId)).size,
      attempts: attempts.length,
      downloaded: attempts.filter((attempt) => attempt.status === "downloaded" || attempt.status === "newly_cached").length,
      newlyCached: attempts.filter((attempt) => attempt.status === "newly_cached").length,
      cachedFromLocalSources: records.filter((record) => record.sourcePath || !record.sourceUrl).length,
      notModified: attempts.filter(row => row.notModified).length,
      unchanged: attempts.filter((attempt) => attempt.status === "unchanged").length,
      changed: attempts.filter((attempt) => attempt.status === "updated_content").length,
      updatedContent: attempts.filter((attempt) => attempt.status === "updated_content").length,
      unavailable: attempts.filter((attempt) => attempt.status === "unavailable").length,
      failed: attempts.filter((attempt) => attempt.status === "failed").length,
      blockedByNetwork: attempts.filter((attempt) => attempt.status === "blocked_by_network").length,
      securityRejected: attempts.filter((attempt) => attempt.status === "security_rejected").length,
      changedCacheRecords: changedRecords.length + priorAttempts.filter(row => row.status === "updated_content").length,
      prunedOrphanedHashMismatches: prunedOrphanedHashMismatches.length,
    },
    prunedOrphanedHashMismatches,
  };

  const changeLog = readJson<{ generatedAt?: string; changes?: unknown[] }>(CHANGE_LOG_PATH, { changes: [] });
  const changes = [
    ...(changeLog.changes ?? []),
    ...batchAttempts
      .filter((attempt) => attempt.status === "downloaded" || attempt.status === "newly_cached" || attempt.status === "updated_content" || attempt.status === "unavailable")
      .map((attempt) => ({ ...attempt, detectedAt: now })),
  ].slice(-1000);

  writeAtomic(INDEX_PATH, `${JSON.stringify({ generatedAt: now, cacheRoot: path.relative(process.cwd(), CACHE_DIR), records, audit }, null, 2)}\n`);
  writeAtomic(REFRESH_STATE_PATH, `${JSON.stringify({ generatedAt: now, records: [...refreshState.values()] }, null, 2)}\n`);
  writeAtomic(RUN_PATH, `${JSON.stringify({ generatedAt: now, runId, pipelineRunId: process.env.DATAOPS_PIPELINE_RUN_ID || null, limit, timeoutMs, maxBytes, maxRedirects, userAgent, filters: batchFilters, batches, attempts, audit }, null, 2)}\n`);
  writeAtomic(CHANGE_LOG_PATH, `${JSON.stringify({ generatedAt: now, changes }, null, 2)}\n`);
  console.log(`Retrieved/cached ${records.length} public meeting documents at ${INDEX_PATH}`);
  console.log(JSON.stringify(audit.totals, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
