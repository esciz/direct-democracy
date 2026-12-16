import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { slugify } from "@/lib/public-meetings/shared";
import { linkedMeetingDocuments } from "@/lib/public-meetings/document-links";
import { verifiedViewer, viewerQuarantine, type ViewerCacheEntry as CacheEntry } from "@/lib/public-meetings/verified-viewer";
import type { PublicBodyRecord, PublicMeetingItemRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const OUTPUT_PATH = path.join(GENERATED_DIR, "public-meeting-source-documents.json");
const PRIORITY_SOURCE_IDS = new Set([
  "carson-city-board-of-supervisors",
  "reno-city-council",
  "sparks-city-council",
  "washoe-county-commission",
  "clark-county-commission",
  "las-vegas-city-council",
  "henderson-city-council",
  "north-las-vegas-city-council",
  "clark-county-school-district",
  "nshe-board-of-regents",
  "nv-legislature",
  "nv-senate",
  "nv-assembly",
]);

type SourceDocumentType = "agenda" | "minutes" | "packet" | "staff_report" | "attachment" | "vote_record" | "result_page" | "supporting_document" | "unknown";

export type SourceDocumentRecord = {
  id: string;
  meetingId: string;
  meetingItemIds: string[];
  bodyId: string | null;
  organizationId: string | null;
  jurisdiction: string | null;
  documentType: SourceDocumentType;
  sourceUrl: string | null;
  sourcePath: string | null;
  sourceHost: string | null;
  sourcePlatform: string;
  cached: boolean;
  cachedPath: string | null;
  contentHash: string | null;
  sizeBytes: number | null;
  discoveredAt: string;
  retrievalStatus: "local_cached" | "remote_discovered" | "missing" | "unreadable_local";
  priorityBody: boolean;
  provenance: Array<{ meetingId: string; meetingItemId: string | null; field: string; parentDocumentId?: string; parentContentHash?: string; itemNumber?: string }>;
  sourcePaths?: string[];
  identityBaseId?: string;
};

type TextDocumentIdentity = { documentId: string; meetingId: string; documentType: string; sourceUrl?: string | null; sourcePath?: string | null; sourceContentHash?: string | null; extractedTextPath?: string | null };

function documentIdentity(record: SourceDocumentRecord) {
  // A byte hash identifies content, not the meeting that owns it. Unreadable
  // files must use their full path; a truncated path slug is not an identity.
  const source = record.sourceUrl ? `url:${record.sourceUrl}` : record.contentHash ? `sha256:${record.contentHash}` : `path:${record.sourcePath}`;
  return JSON.stringify([record.meetingId, record.bodyId, record.organizationId, record.documentType, source]);
}

/** Consolidate exact owners, then disambiguate shared bytes without losing history. */
export function reconcileSourceDocumentIdentities(records: SourceDocumentRecord[], previous: SourceDocumentRecord[] = [], texts: TextDocumentIdentity[] = []) {
  const groups = new Map<string, SourceDocumentRecord[]>();
  for (const record of records) {
    const key = documentIdentity(record);
    const group = groups.get(key) ?? [];
    group.push(record); groups.set(key, group);
  }
  const previousByIdentity = new Map<string, SourceDocumentRecord[]>();
  for (const record of previous) {
    const key = documentIdentity(record);
    previousByIdentity.set(key, [...(previousByIdentity.get(key) ?? []), record]);
  }
  const merged = [...groups].map(([key, group]) => {
    const preferred = group.find(record => record.cached && record.cachedPath) ?? group[0];
    const priorScoped = previousByIdentity.get(key)?.find(record => record.identityBaseId);
    const baseId = preferred.identityBaseId ?? preferred.id;
    const id = priorScoped?.id ?? preferred.id;
    const provenance = new Map(group.flatMap(record => record.provenance).map(entry => [JSON.stringify(entry), entry]));
    return { key, record: { ...preferred, id, identityBaseId: priorScoped?.identityBaseId ?? baseId,
      meetingItemIds: [...new Set(group.flatMap(record => record.meetingItemIds))],
      sourcePaths: [...new Set(group.flatMap(record => [record.sourcePath, ...(record.sourcePaths ?? [])]).filter((value): value is string => Boolean(value)))],
      provenance: [...provenance.values()], priorityBody: group.some(record => record.priorityBody) } };
  });
  const claims = new Map<string, typeof merged>();
  for (const entry of merged) claims.set(entry.record.id, [...(claims.get(entry.record.id) ?? []), entry]);
  const used = new Set(merged.map(entry => entry.record.id));
  for (const [id, entries] of claims) {
    if (entries.length === 1) continue;
    const retainedOwners = entries.filter(({ key }) => previousByIdentity.get(key)?.some(record => record.id === id && record.identityBaseId));
    const ledgerOwners = entries.filter(({ record }) => texts.some(text => text.documentId === id
      && text.meetingId === record.meetingId && text.documentType === record.documentType
      && (Boolean(record.contentHash && text.sourceContentHash === record.contentHash)
        || Boolean(record.sourceUrl && text.sourceUrl === record.sourceUrl)
        || Boolean(text.sourcePath && record.sourcePaths?.includes(text.sourcePath)))));
    const owner = retainedOwners.length === 1 ? retainedOwners[0] : ledgerOwners.length === 1 ? ledgerOwners[0] : [...entries].sort((a, b) => a.key.localeCompare(b.key))[0];
    for (const entry of entries) {
      if (entry === owner) continue;
      const scopedId = `meeting-source-document-${hashText(`${entry.record.identityBaseId}\n${entry.key}`)}`;
      if (used.has(scopedId)) throw new Error(`Conflicting scoped source-document identity: ${scopedId}`);
      entry.record.id = scopedId;
      used.add(scopedId);
    }
  }
  const result = merged.map(entry => entry.record);
  if (new Set(result.map(record => record.id)).size !== result.length) throw new Error("Source-document IDs must be unique");
  return result;
}

function readJson<T>(fileName: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path.join(GENERATED_DIR, fileName), "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

function hashText(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hashFile(localPath: string) {
  try {
    const absolutePath = path.isAbsolute(localPath) ? localPath : path.join(process.cwd(), localPath);
    return createHash("sha256").update(readFileSync(absolutePath)).digest("hex");
  } catch {
    return null;
  }
}

function fileSize(localPath: string) {
  try {
    const absolutePath = path.isAbsolute(localPath) ? localPath : path.join(process.cwd(), localPath);
    return statSync(absolutePath).size;
  } catch {
    return null;
  }
}

function hostFor(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function platformFor(value: string) {
  const lower = value.toLowerCase();
  if (lower.includes("legistar")) return "legistar";
  if (lower.includes("primegov") || lower.includes("publicportal")) return "primegov";
  if (lower.includes("boarddocs")) return "boarddocs";
  if (lower.includes("diligent")) return "diligent";
  if (lower.includes("granicus")) return "granicus";
  if (lower.includes("leg.state.nv.us")) return "nevada_legislature";
  return "civic_website";
}

function documentTypeFor(value: string, field: string): SourceDocumentType {
  // Older records saved an accessible Legistar agenda as a packet.
  if (/^https?:\/\/[^/]+\.legistar\.com\/View\.ashx\?/i.test(value)) {
    const mode = new URL(value).searchParams.get("M");
    if (mode === "AADA" || mode === "A") return "agenda";
    if (mode === "M") return "minutes";
  }
  if (field === "minutes_url") return "minutes";
  if (field === "agenda_url") return "agenda";
  if (field === "packet_url") return "packet";
  if (/\.json$/i.test(value)) return "supporting_document";
  // Ignore provider names such as agendas.cityofsparks.us when inferring a role.
  const lower = (/^https?:/i.test(value) ? new URL(value).pathname.split("/").at(-1)! : value).toLowerCase();
  if (/staff[-_+ ]*(?:%20)?report/.test(lower)) return "staff_report";
  if (lower.includes("agenda-packet") || lower.includes("packet")) return "packet";
  if (lower.includes("minutes") || lower.includes("journal")) return "minutes";
  if (lower.includes("agenda")) return "agenda";
  if (lower.includes("staff") || lower.includes("report")) return "staff_report";
  if (lower.includes("attachment") || lower.includes("support")) return "attachment";
  if (lower.includes("vote") || lower.includes("rollcall") || lower.includes("roll-call")) return "vote_record";
  if (lower.includes("result")) return "result_page";
  if (lower.includes(".pdf") || lower.includes("document")) return "supporting_document";
  return "unknown";
}

function isNonMeetingUtilitySource(sourceUrl: string | null, sourcePath: string | null) {
  const value = `${sourceUrl ?? ""} ${sourcePath ?? ""}`.toLowerCase();
  // Provider calendar/detail navigation is evidence for a meeting's existence,
  // not its agenda text. In particular, the hostname "agendas" is not a label.
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return true;
      if (/(^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|swagit\.com|forms\.office\.com)$/.test(url.hostname)
        || /\.(?:ics|mov|mp[34]|webm|m3u8)$/i.test(url.pathname)) return true;
      if (url.hostname.endsWith(".legistar.com") && (url.searchParams.get("M") === "IC" || /^\/(?:Calendar|Video)\.aspx$/i.test(url.pathname))) return true;
      if (url.hostname.endsWith(".granicus.com") && /^\/ViewPublisher\.php$/i.test(url.pathname)) return true;
      if (url.hostname.endsWith(".primegov.com") && /^\/(?:api\/v2\/PublicPortal\/List(?:Archived|Upcoming)Meetings|public\/portal)\/?$/i.test(url.pathname)) return true;
      if (url.hostname === "drive.google.com" && /^\/drive\/folders\//.test(url.pathname)) return true;
      if (url.pathname === "/" && !url.search) return true;
      if (/\/onbaseagendaonline\/?$/i.test(url.pathname) || /\/\d+agendaonline\/?$/i.test(url.pathname) || /\/MeetingInformation\.aspx$/i.test(url.pathname) || /\/Meetings\/ViewMeeting$/i.test(url.pathname)) return true;
    } catch { return true; }
  }
  return (
    value.includes("/api/opendata/getmatomoconfig") ||
    value.includes("/api/v2/publicportal/getarchivedmeetingyears") ||
    value.includes("/shared/getfontsizecookie") ||
    value.includes("/residents/sign-up/voter-registration") ||
    value.includes("/government/departments/city-clerk/elections/voter-information") ||
    value.includes("/government/departments/city-clerk/elections/kids-vote") ||
    value.includes("?splash=") ||
    value.includes("/metadata/undated-api-json-") ||
    value.includes("/mediaplayer.php") ||
    value.includes("gov.nv.gov/boards/") ||
    value.includes("/app/nelis/rel/83rd2025/house/senate") ||
    value.includes("/app/nelis/rel/83rd2025/house/assembly") ||
    value.includes("/government/public-meeting-agendas") ||
    value.includes("/residents/sign-up/agenda-requests") ||
    value.includes("/agenda-requests") ||
    value.includes("/agendas-back-up-minutes-video") ||
    value.includes("board.nsf/bd-getmeetingslistforseo") ||
    value.includes("board.nsf/public") ||
    value.includes("/division/research/content/items/bill-draft-requests-allowed-by-entity") ||
    value.includes("/bills/undated-bdrs-allowed-by-entity-")
  );
}

function addDocument(
  map: Map<string, SourceDocumentRecord>,
  input: {
    meeting: PublicMeetingRecord;
    body: PublicBodyRecord | undefined;
    meetingItemId: string | null;
    field: string;
    sourceUrl?: string | null;
    sourcePath?: string | null;
    discoveredAt: string;
    linked?: { parentDocumentId: string; parentContentHash: string; itemNumber?: string };
    documentType?: SourceDocumentType;
  },
) {
  // A fragment identifies a place in a document, never different download bytes.
  const sourceUrl = input.sourceUrl?.trim().replace(/#.*$/, "").replace(/&amp;/gi, "&") || null;
  const sourcePath = input.sourcePath ?? null;
  if (!sourceUrl && !sourcePath) return;
  if (isNonMeetingUtilitySource(sourceUrl, sourcePath)) return;
  const key = sourceUrl ? `url:${sourceUrl}` : `path:${sourcePath}`;
  const provenance = { meetingId: input.meeting.id, meetingItemId: input.meetingItemId, field: input.field, ...input.linked };
  const existing = map.get(key);
  if (existing) {
    // Explicit ownership wins over a generic link in a later approval agenda.
    const primary = ["minutes_url", "agenda_url", "packet_url"];
    if (primary.includes(input.field) && !existing.provenance.some(entry => primary.includes(entry.field) && (entry.field === "minutes_url" || input.field !== "minutes_url"))) {
      existing.documentType = documentTypeFor(sourceUrl!, input.field);
      existing.meetingId = input.meeting.id;
      existing.bodyId = input.meeting.public_body_id;
      existing.organizationId = input.body?.seed_source_id ?? null;
      existing.jurisdiction = input.body?.jurisdiction ?? null;
      existing.priorityBody = input.body ? PRIORITY_SOURCE_IDS.has(input.body.seed_source_id) : false;
    }
    if (input.meetingItemId && existing.meetingId === input.meeting.id && !existing.meetingItemIds.includes(input.meetingItemId)) existing.meetingItemIds.push(input.meetingItemId);
    existing.provenance.push(provenance);
    return;
  }
  // Many agenda items point at the same large packet. Read/hash it only once.
  const sizeBytes = sourcePath ? fileSize(sourcePath) : null;
  const contentHash = sourcePath ? hashFile(sourcePath) : null;
  const cached = Boolean(sourcePath && sizeBytes && contentHash);
  const valueForType = sourceUrl ?? sourcePath!;
  map.set(key, {
    id: `meeting-source-document-${sourceUrl ? hashText(sourceUrl) : slugify(contentHash ?? key).slice(0, 64)}`,
    meetingId: input.meeting.id,
    meetingItemIds: input.meetingItemId ? [input.meetingItemId] : [],
    bodyId: input.meeting.public_body_id,
    organizationId: input.body?.seed_source_id ?? null,
    jurisdiction: input.body?.jurisdiction ?? null,
    documentType: input.documentType ?? documentTypeFor(valueForType, input.field),
    sourceUrl,
    sourcePath,
    sourceHost: hostFor(sourceUrl),
    sourcePlatform: platformFor(valueForType),
    cached,
    cachedPath: cached ? sourcePath : null,
    contentHash,
    sizeBytes,
    discoveredAt: input.discoveredAt,
    retrievalStatus: cached ? "local_cached" : sourceUrl ? "remote_discovered" : sourcePath ? "unreadable_local" : "missing",
    priorityBody: input.body ? PRIORITY_SOURCE_IDS.has(input.body.seed_source_id) : false,
    provenance: [provenance],
  });
}

export function discoverDocuments() {
  const discoveredAt = new Date().toISOString();
  const meetings = readJson<PublicMeetingRecord[]>("public-meetings.json", []);
  const items = readJson<PublicMeetingItemRecord[]>("public-meeting-items.json", []);
  const bodies = readJson<PublicBodyRecord[]>("public-meeting-bodies.json", []);
  const bodyById = new Map(bodies.map((body) => [body.id, body]));
  const meetingById = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const records = new Map<string, SourceDocumentRecord>();
  const previous = readJson<{ records?: SourceDocumentRecord[] }>("public-meeting-source-documents.json", { records: [] }).records ?? [];
  const textRecords = readJson<{ records?: TextDocumentIdentity[] }>("public-meeting-document-text.json", { records: [] }).records ?? [];
  const cache = readJson<{ records: CacheEntry[] }>("public-meeting-document-cache-index.json", { records: [] }).records;
  const attempts = readJson<{ records: Array<{ documentId: string }> }>("public-meeting-document-refresh-state.json", { records: [] }).records;
  const cacheById = new Map(cache.map(row => [row.documentId, row]));
  const itemKey = (meetingId: string, number: string) => `${meetingId}:${number.trim().toLowerCase().replace(/[.)]+$/, "")}`;
  const itemIds = new Map<string, string | null>();
  if (!meetings.length && previous.length) throw new Error("Empty meeting list would remove the existing document ledger");

  for (const meeting of meetings) {
    const body = bodyById.get(meeting.public_body_id);
    addDocument(records, { meeting, body, meetingItemId: null, field: "agenda_url", sourceUrl: meeting.agenda_url, discoveredAt });
    addDocument(records, { meeting, body, meetingItemId: null, field: "minutes_url", sourceUrl: meeting.minutes_url, discoveredAt });
    addDocument(records, { meeting, body, meetingItemId: null, field: "packet_url", sourceUrl: meeting.packet_url, discoveredAt });
    addDocument(records, { meeting, body, meetingItemId: null, field: "transcript_url", sourceUrl: meeting.transcript_url, discoveredAt });
    for (const sourceUrl of meeting.source_urls ?? []) addDocument(records, { meeting, body, meetingItemId: null, field: "source_urls", sourceUrl, discoveredAt });
  }

  for (const item of items) {
    const meeting = meetingById.get(item.meeting_id);
    if (!meeting) continue;
    const body = bodyById.get(meeting.public_body_id);
    addDocument(records, { meeting, body, meetingItemId: item.id, field: "item_source_url", sourceUrl: item.source_url, discoveredAt });
    if (item.item_number && item.parser_status !== "needs_review" && item.source_document_type !== "minutes") {
      const key = itemKey(meeting.id, item.item_number);
      itemIds.set(key, itemIds.has(key) ? null : item.id);
    }
  }

  // Snapshot the frontier. Links found below never become more viewers during
  // this pass, and a cache row by itself cannot instantiate a meeting.
  const linked = new Set<string>();
  const contestedLinks = new Set<string>();
  const quarantine = viewerQuarantine();
  const viewerAudit = { verified: 0, unverified: 0, ambiguous: 0, truncatedLinks: 0 };
  for (const parent of [...records.values()]) {
    const entry = cacheById.get(parent.id);
    if (!entry || !entry.contentType?.includes("html") || !parent.sourceUrl || !entry.sourceUrl
      || !parent.provenance.some(p => ["agenda_url", "packet_url", "minutes_url", "source_urls"].includes(p.field))) continue;
    const meeting = meetingById.get(parent.meetingId)!;
    if (meeting.source_method === "manual_fixture") continue;
    if (parent.provenance.some(p => p.meetingId !== meeting.id)
      || (entry.meetingId !== meeting.id && !meeting.meeting_alias_ids?.includes(entry.meetingId))) {
      viewerAudit.ambiguous++;
      continue;
    }
    const html = entry.sourceUrl === parent.sourceUrl && verifiedViewer(entry, quarantine);
    if (!html) { viewerAudit.unverified++; continue; }
    viewerAudit.verified++;
    const links = linkedMeetingDocuments(parent.sourceUrl, meeting.meeting_date, html);
    viewerAudit.truncatedLinks += links.truncated;
    for (const { sourceUrl, documentType, itemNumber } of links.records) {
      const existing = records.get(`url:${sourceUrl}`);
      if (contestedLinks.has(sourceUrl)) continue;
      if (existing && existing.meetingId !== meeting.id) {
        // Don't let iteration order pick an owner of an ambiguous new link.
        // An explicit, independently discovered source always keeps its owner.
        if (linked.delete(sourceUrl)) {
          records.delete(`url:${sourceUrl}`);
          contestedLinks.add(sourceUrl);
        }
        viewerAudit.ambiguous++;
        continue;
      }
      if (existing && existing.provenance.every(p => p.field === "item_source_url")) {
        // An opaque URL embedded by the prior run must keep its verified role.
        existing.documentType = documentType;
      }
      addDocument(records, { meeting, body: bodyById.get(meeting.public_body_id),
        meetingItemId: itemNumber ? itemIds.get(itemKey(meeting.id, itemNumber)) ?? null : null,
        field: `viewer_${documentType}`, sourceUrl, discoveredAt, documentType,
        linked: { parentDocumentId: parent.id, parentContentHash: entry.contentHash, itemNumber } });
      if (!existing) linked.add(sourceUrl);
    }
  }

  // Generated copies and extracted text are evidence for the indexed source,
  // not new documents. Keep unmatched local imports and orphaned evidence.
  const derivatives = new Map<string, string>();
  for (const entry of cache) {
    const original = entry.sourceUrl && records.get(`url:${entry.sourceUrl}`);
    if (original && original.meetingId === entry.meetingId && original.id === entry.documentId
      && entry.stableLocalPath?.startsWith("data/generated/public-meeting-document-cache/")) {
      derivatives.set(entry.stableLocalPath, entry.meetingId);
    }
  }
  for (const text of textRecords) {
    const entry = cacheById.get(text.documentId);
    if (entry && derivatives.get(entry.stableLocalPath) === text.meetingId && text.sourceContentHash === entry.contentHash
      && text.extractedTextPath?.startsWith("data/generated/public-meeting-document-text-cache/")) {
      derivatives.set(text.extractedTextPath, text.meetingId);
    }
  }
  const skippedCopies = new Set<string>();
  function addLocal(meeting: PublicMeetingRecord, meetingItemId: string | null, field: string, sourcePath?: string | null) {
    if (!sourcePath) return;
    if (derivatives.get(sourcePath) === meeting.id) { skippedCopies.add(sourcePath); return; }
    addDocument(records, { meeting, body: bodyById.get(meeting.public_body_id), meetingItemId, field, sourcePath, discoveredAt });
  }
  for (const meeting of meetings) {
    for (const sourcePath of meeting.source_local_paths ?? []) addLocal(meeting, null, "source_local_paths", sourcePath);
  }
  for (const item of items) {
    const meeting = meetingById.get(item.meeting_id);
    if (!meeting) continue;
    addLocal(meeting, item.id, "item_source_local_path", item.source_local_path);
    addLocal(meeting, item.id, "item_cached_text_path", item.cached_text_path);
  }

  const documents = reconcileSourceDocumentIdentities([...records.values()], previous, textRecords)
    .sort((left, right) => Number(right.priorityBody) - Number(left.priorityBody) || left.documentType.localeCompare(right.documentType));
  const knownUrls = new Set([...previous, ...cache].map(row => row.sourceUrl));
  const attempted = new Set(attempts.map(row => row.documentId));
  const newLinkedDocumentIds = documents.filter(row => row.sourceUrl && linked.has(row.sourceUrl) && !knownUrls.has(row.sourceUrl)
    && row.retrievalStatus === "remote_discovered" && !cacheById.has(row.id) && !attempted.has(row.id)).map(row => row.id);
  const audit = {
    generatedAt: discoveredAt,
    viewerAudit,
    totals: {
      meetingsScanned: meetings.length,
      documentsDiscovered: documents.length,
      priorityDocuments: documents.filter((document) => document.priorityBody).length,
      localCached: documents.filter((document) => document.retrievalStatus === "local_cached").length,
      remoteDiscovered: documents.filter((document) => document.retrievalStatus === "remote_discovered").length,
      unreadableLocal: documents.filter((document) => document.retrievalStatus === "unreadable_local").length,
      pdfDocuments: documents.filter(document => /\.pdf(?:$|\?)/i.test(document.sourceUrl ?? document.sourcePath ?? "")).length,
      linkedDocuments: linked.size,
      newLinkedDocuments: newLinkedDocumentIds.length,
      duplicateCachePathsExcluded: skippedCopies.size,
    },
    documentTypeCounts: documents.reduce<Record<string, number>>((counts, document) => {
      counts[document.documentType] = (counts[document.documentType] ?? 0) + 1;
      return counts;
    }, {}),
    platformCounts: documents.reduce<Record<string, number>>((counts, document) => {
      counts[document.sourcePlatform] = (counts[document.sourcePlatform] ?? 0) + 1;
      return counts;
    }, {}),
  };
  return { generatedAt: discoveredAt, records: documents, newLinkedDocumentIds, audit };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(GENERATED_DIR, { recursive: true });
  const artifact = discoverDocuments();
  const temporary = `${OUTPUT_PATH}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(artifact, null, 2)}\n`);
  renameSync(temporary, OUTPUT_PATH);
  console.log(`Discovered ${artifact.records.length} public meeting source documents at ${OUTPUT_PATH}`);
  console.log(JSON.stringify(artifact.audit.totals, null, 2));
}
