import { carsonCalendarName } from "./carson-calendar-labels";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, lstat, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { agendaTitleText, nativeAgendaRange } from "@/lib/public-meetings/agenda-section";
import { meetingTextConflict, verifiedPdfPageCount } from "@/lib/public-meetings/meeting-text-evidence";
import { cleanMeetingText, meetingItemSummaryFields } from "@/lib/public-meetings/meeting-brief";
import { legistarMeetingDocuments } from "@/lib/public-meetings/document-links";

import { reconcileNevadaAgencyMeetingHistory } from "@/lib/public-meetings/nevada-agency-identity";
import { reconcileCrossProviderMeetingIdentities } from "@/lib/public-meetings/cross-provider-identity";
import { writePublicCivicCaseArtifacts } from "@/lib/public-cases/public-civic-cases";
import {
  PUBLIC_MEETING_OUTPUT_FILES,
  PUBLIC_MEETING_PATHS,
  absolutePublicMeetingPath,
  inferPolicyArea,
  normalizeTextLines,
  normalizeWhitespace,
  safeUrl,
  seedToBodyId,
  slugify,
  stripHtml,
  summarizeText,
} from "@/lib/public-meetings/shared";
import { applyOfficialActionMatches, loadOfficialActionMatchCandidates } from "@/lib/public-meetings/official-action-matcher";
import { importPublicMeetingOfficialRosters } from "@/lib/public-meetings/official-rosters";
import { extractOfficialActionsForItem, extractTopicOutcome, itemHasUnnamedVoteOutcome } from "@/lib/public-meetings/official-actions";
import { buildMeetingVotingCards } from "@/lib/public-meetings/voting-cards";
import { writePublicMeetingRuntimeArtifacts } from "@/lib/public-meetings/runtime-artifacts";
import { discoverNevadaAgencyMeetings, isNevadaAgencySource, meetingTime, nevadaMeetingDate } from "@/lib/public-meetings/nevada-agency-sources";
import { discoverNevadaPriorityMeetings, isNevadaPrioritySource, reconcilePriorityMeetingIdentities, reconcilePriorityRetainedMetadataPaths, removeMisclassifiedSchoolPortalDocuments, type RetainedPrimeGovEvidence } from "@/lib/public-meetings/nevada-priority-sources";
import { reconcileCarsonGranicusIdentities } from "@/lib/public-meetings/carson-granicus-identity";
import { civicEventDay } from "@/lib/events/lifecycle";
import { observedParentNotices, observedSchoolNotices, type SchoolCalendarObservation } from "@/lib/public-meetings/nevada-agency-sources";
import { recoverCarsonSchoolDocuments } from "@/lib/public-meetings/carson-school-folders";
import { carsonSupervisorNotices, discoverCarsonPublicCalendar, NEVADA_NOTICES } from "@/lib/public-meetings/carson-calendar";
import type {
  CitizenVoteQuestionRecord,
  MeetingIngestionStatus,
  MeetingItemType,
  OfficialMeetingActionRecord,
  PublicBodyRecord,
  PublicMeetingDocumentType,
  PublicMeetingExtractionMethod,
  PublicMeetingImportDocument,
  PublicMeetingIngestionReport,
  PublicMeetingItemRecord,
  PublicMeetingProviderReport,
  PublicMeetingRecord,
  PublicMeetingSourceSeed,
  VoteChoice,
  VoteRecord,
} from "@/lib/public-meetings/types";

type ExtractedDocument = {
  importDocument: PublicMeetingImportDocument;
  body: PublicBodyRecord | null;
  text: string;
  hash: string | null;
  cachedTextPath: string | null;
  rawPath: string | null;
  method: PublicMeetingExtractionMethod;
  status: MeetingIngestionStatus;
  error: string | null;
};

type ParsedItemDraft = {
  itemNumber: string | null;
  title: string;
  sourceText: string;
  confidence: number;
  validatedHeading?: boolean;
  sourcePage?: number | null;
};

const SUPPORTED_EXTENSIONS = new Set([".pdf", ".txt", ".text", ".html", ".htm"]);
const MANIFEST_NAMES = new Set(["manifest.json"]);
const HISTORICAL_BACKFILL_START = Date.parse("2024-01-01T00:00:00-08:00");
const UPCOMING_DISCOVERY_END = new Date(new Date().setMonth(new Date().getMonth() + 18)).getTime();

type ArchiveMeetingDraft = {
  id: string;
  sourceId: string;
  publicBodyName: string;
  jurisdiction: string;
  level: PublicMeetingSourceSeed["level"];
  meetingDate: string;
  meetingType: string | null;
  title: string;
  agendaUrl: string | null;
  minutesUrl: string | null;
  packetUrl: string | null;
  videoUrl: string | null;
  sourceUrl: string | null;
  sourceUrls: string[];
  sourceDocumentCount: number;
  meetingSummary: string | null;
  itemHints?: ParsedItemDraft[];
  meetingStatus?: "scheduled" | "cancelled" | "rescheduled";
  meetingCategory?: "government" | "parent_organization";
  aliasMeetingIds?: string[];
  sourceIdentityEvidence?: string[];
  retainedMetadataPaths?: string[];
  meetingTimeKnown?: boolean;
  location?: string | null;
};

type ArchiveDiscoveryResult = {
  drafts: ArchiveMeetingDraft[];
  providerReports: PublicMeetingProviderReport[];
  errors: PublicMeetingIngestionReport["errors"];
};

function hashBuffer(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function hashText(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function isMeetingDateInDiscoveryWindow(meetingDate: string | null): meetingDate is string {
  if (!meetingDate) return false;
  const timestamp = Date.parse(meetingDate);
  return Number.isFinite(timestamp) && timestamp >= HISTORICAL_BACKFILL_START && timestamp <= UPCOMING_DISCOVERY_END;
}

async function readJsonFile<T>(relativePath: string, fallback: T): Promise<T> {
  const filePath = absolutePublicMeetingPath(relativePath);
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function writeJsonFile(relativePath: string, value: unknown) {
  const filePath = absolutePublicMeetingPath(relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporaryPath, filePath);
}

function decodeHtml(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function absolutizeUrl(url: string | null | undefined, baseUrl: string) {
  const cleaned = decodeHtml(url).trim();
  if (!cleaned || /^javascript:/i.test(cleaned)) return null;
  try {
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return null;
  }
}

export async function fetchPublicMeetingArchiveText(url: string) {
  const eurekaCalendar = new URL(url).hostname === "events.eurekacountynv.gov";
  for (let attempt = 0; attempt < (eurekaCalendar ? 2 : 1); attempt += 1) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        // This Govstack origin returns Azure Front Door OriginConnectionAborted
        // for the longer archive User-Agent. Keep an honest collector identity.
        "user-agent": eurekaCalendar ? "Direct Democracy civic meeting collector"
          : "Direct Democracy civic meeting archive backfill; source-attribution research crawler",
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    if (response.ok) return response.text();
    await response.body?.cancel();
    if (eurekaCalendar && attempt === 0 && [500, 502, 503, 504].includes(response.status)) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      continue;
    }
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  throw new Error(`Fetch failed for ${url}`);
}
const fetchText = fetchPublicMeetingArchiveText;

async function fetchBuffer(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    headers: {
      "user-agent": "Direct Democracy civic meeting document parser; source-attribution research crawler",
      accept: "application/pdf,text/html,application/xhtml+xml,*/*;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function parseArchiveDate(value: string) {
  const normalized = decodeHtml(value).replace(/\s+/g, " ").trim();
  const match = normalized.match(/\b([A-Z][a-z]{2,8})\s+(\d{1,2}),\s+(20\d{2})(?:\s+-\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/);
  if (!match) return null;
  const month = match[1];
  const day = match[2];
  const year = match[3];
  const hour = match[4] ?? "8";
  const minute = match[5] ?? "30";
  const meridiem = match[6] ?? "AM";
  const fallback = Date.parse(`${month} ${day}, ${year} ${hour}:${minute} ${meridiem} GMT-0700`);
  return Number.isFinite(fallback) ? new Date(fallback).toISOString() : null;
}

function parseUsDate(value: string) {
  const match = normalizeWhitespace(value).match(/\b(0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])[-/](20\d{2})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/i);
  if (!match) return null;
  const hour = match[4] ?? "8";
  const minute = match[5] ?? "30";
  const meridiem = match[6] ?? "AM";
  const parsed = Date.parse(`${match[1]}/${match[2]}/${match[3]} ${hour}:${minute} ${meridiem} GMT-0700`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function parseCells(rowHtml: string) {
  return [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1]);
}

function cellText(cellHtml: string) {
  return normalizeWhitespace(stripHtml(decodeHtml(cellHtml)));
}

function extractCellLinks(cellHtml: string, baseUrl: string) {
  const links: Array<{ label: string; href: string }> = [];
  for (const match of cellHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1];
    const label = cellText(match[2]);
    const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
    const onClickMatch = attrs.match(/window\.open\(["']([^"']+)["']/i);
    const href = absolutizeUrl(onClickMatch?.[1] ?? hrefMatch?.[1], baseUrl);
    if (href) links.push({ label, href });
  }
  return links;
}

function inferMeetingTypeFromTitle(title: string) {
  const value = title.toLowerCase();
  if (value.includes("special")) return "Special meeting";
  if (value.includes("work session")) return "Work session";
  if (value.includes("joint")) return "Joint meeting";
  if (value.includes("hearing")) return "Public hearing";
  return "Regular meeting";
}

function makeProviderReport(seed: PublicMeetingSourceSeed, drafts: ArchiveMeetingDraft[], options?: { supported?: boolean; failures?: number; notes?: string | null }): PublicMeetingProviderReport {
  const dates = drafts.map((draft) => draft.meetingDate).filter(Boolean).sort();
  return {
    source_id: seed.id,
    provider_name: seed.name,
    jurisdiction: seed.jurisdiction,
    scraper_type: seed.scraperType,
    historical_ingestion_supported: options?.supported ?? drafts.length > 0,
    meetings_discovered: drafts.length,
    meetings_parsed: drafts.length,
    minutes_parsed: drafts.filter((draft) => Boolean(draft.minutesUrl)).length,
    agenda_packets_parsed: drafts.filter((draft) => Boolean(draft.packetUrl)).length,
    failures: options?.failures ?? 0,
    oldest_meeting_found: dates[0] ?? null,
    newest_meeting_found: dates.at(-1) ?? null,
    notes: options?.notes ?? null,
  };
}

function extractPlainLanguage(title: string, sourceText: string) {
  const summary = summarizeText(title.replace(/^(?:item\s+)?(?:\d{1,3}[a-z]?|[A-Z])[\.)]\s+/i, ""), 220) || "Meeting topic";
  const policyArea = inferPolicyArea(`${title} ${sourceText}`);
  const fiscalImpact = extractFiscalImpact(sourceText);
  const voteOutcome = extractVoteResult(sourceText);
  return {
    oneSentenceSummary: summary.endsWith(".") ? summary : `${summary}.`,
    plainEnglishExplanation: summarizeText(`This agenda topic concerns ${summary.charAt(0).toLowerCase()}${summary.slice(1)}${policyArea !== "Other" ? ` It is classified under ${policyArea}.` : ""}`, 520),
    whyItMatters: summarizeText(
      fiscalImpact
        ? `It may affect public spending or services because the materials mention ${fiscalImpact}.`
        : `It may affect residents, services, rules, or public resources connected to ${policyArea === "Other" ? "local government operations" : policyArea.toLowerCase()}.`,
      420,
    ),
    affectedGroups: inferAffectedGroups(`${title} ${sourceText}`),
    financialImpact: fiscalImpact,
    voteOutcome,
  };
}

function inferAffectedGroups(text: string) {
  const value = text.toLowerCase();
  const groups = new Set<string>();
  if (/\bresident|neighborhood|community|public comment\b/.test(value)) groups.add("Residents");
  if (/\bstudent|school|teacher|trustee|district\b/.test(value)) groups.add("Students and schools");
  if (/\bbusiness|vendor|contract|license|permit\b/.test(value)) groups.add("Businesses and vendors");
  if (/\bdeveloper|zoning|parcel|land use|subdivision|planning\b/.test(value)) groups.add("Property owners and developers");
  if (/\bsheriff|police|fire|emergency|public safety\b/.test(value)) groups.add("Public safety agencies");
  if (/\broad|street|transportation|transit|sidewalk\b/.test(value)) groups.add("Drivers, riders, and pedestrians");
  if (/\bwater|utility|sewer|environment\b/.test(value)) groups.add("Utility customers and environmental stakeholders");
  return [...groups].slice(0, 6);
}

function extractOfficialNames(text: string) {
  const names = new Set<string>();
  for (const match of text.matchAll(/\b(?:Commissioner|Councilmember|Mayor|Supervisor|Trustee|Senator|Assembly(?:woman|man|member)?)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3})/g)) {
    names.add(match[1]);
  }
  return [...names].slice(0, 12);
}

function extractOrganizationNames(text: string) {
  const names = new Set<string>();
  for (const match of text.matchAll(/\b([A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+){1,6})\s+(?:LLC|Inc\.?|Corporation|Department|District|Authority|Commission|Board|Committee)\b/g)) {
    names.add(match[0]);
  }
  return [...names].slice(0, 12);
}

function extractAgendaItemHintsFromDetail(text: string): ParsedItemDraft[] {
  const normalized = normalizeWhitespace(text);
  const hints: ParsedItemDraft[] = [];
  const itemPattern = /\b(TMP-\d+)\s+\d+\s+([0-9A-Z]+(?:\.[0-9A-Z]+)*)\.?\s+([A-Za-z][A-Za-z /-]{2,40})\s+([\s\S]*?)(?=\s+TMP-\d+\s+\d+\s+[0-9A-Z]+(?:\.[0-9A-Z]+)*\.?\s+[A-Za-z]|\s+Adjournment\b|$)/g;
  for (const match of normalized.matchAll(itemPattern)) {
    const itemNumber = match[2] ?? null;
    const itemType = normalizeWhitespace(match[3]);
    const body = normalizeWhitespace(match[4]);
    if (!body || body.length < 24) continue;
    const title = summarizeText(`${itemNumber ? `${itemNumber}. ` : ""}${itemType}: ${body}`, 180);
    hints.push({
      itemNumber,
      title,
      sourceText: summarizeText(`${match[1]} ${itemType} ${body}`, 1800),
      confidence: 0.72,
    });
  }
  return hints.slice(0, 120);
}

function parseMeetingDateFromDetail(text: string) {
  const match = text.match(/\bMeeting date\/time:\s*(\d{1,2}\/\d{1,2}\/20\d{2}\s+\d{1,2}:\d{2}\s*(?:AM|PM))/i);
  if (!match) return null;
  const parsed = Date.parse(`${match[1]} GMT-0700`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function pickDetailLink(links: Array<{ label: string; href: string }>, labelPattern: RegExp, hrefPattern?: RegExp) {
  return links.find((link) => labelPattern.test(link.label) || (hrefPattern ? hrefPattern.test(link.href) : false))?.href ?? null;
}

function archiveBodyId(seedId: string, bodyName: string) {
  return `body-${seedId}-${slugify(bodyName)}`;
}

function buildArchiveBody(seed: PublicMeetingSourceSeed, bodyName: string, now: string): PublicBodyRecord {
  return {
    id: archiveBodyId(seed.id, bodyName),
    name: bodyName,
    jurisdiction: seed.jurisdiction,
    level: seed.level,
    website: seed.website ?? null,
    source_url: seed.sourceUrl ?? seed.meetingIndexUrl ?? null,
    meeting_index_url: seed.meetingIndexUrl ?? null,
    scraper_type: seed.scraperType,
    active: true,
    seed_source_id: seed.id,
    notes: `Discovered from the official ${seed.name} meeting calendar and archive.`,
    created_at: now,
    updated_at: now,
  };
}

async function discoverCarsonGranicusArchive(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  const archiveUrl = "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2";
  const html = await fetchText(archiveUrl);
  const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, "archive-indexes", `${seed.id}-granicus.html`);
  await mkdir(path.dirname(absolutePublicMeetingPath(rawPath)), { recursive: true });
  await writeFile(absolutePublicMeetingPath(rawPath), html, "utf8");

  const mapped = parseCarsonGranicusArchive(html, seed);
  const previous = await readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_PATHS.meetings, []);
  return reconcileCarsonGranicusIdentities(mapped, previous, {
    onAmbiguity: (message) => console.warn(`Carson meeting identity review: ${message}`),
  });
}

// Joint sessions publish one file per body in a dropdown. Keep those links
// as separate sources. Neither is the primary record of the entire session.
function carsonMinutesOptions(row: string, agendaUrl: string | null) {
  if (!agendaUrl) return [];
  const clip = agendaUrl.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
  if (!clip) return [];
  const documents = new Set<string>();
  for (const [, attrs, options] of row.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    if (!/\bname=["']multiDocSelect["']/i.test(attrs) || attrs.match(/\bid=["']documentSelector_(\d+)["']/i)?.[1] !== clip) continue;
    for (const [, value, label] of options.matchAll(/<option\b[^>]*\svalue=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi)) {
      if (!/^(?:(?:BOS|BOH|RA|PC|GM|Board of Health|Redevelopment Authority) )?(?:Official )?Minutes(?: and Public Comment)?$/i.test(cellText(label))) continue;
      const url = absolutizeUrl(value, agendaUrl);
      const match = url?.match(/^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=(\d+)&doc_id=[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);
      if (url && match?.[1] === clip) documents.add(url);
    }
  }
  return [...documents];
}

/** Granicus includes screen-reader column labels inside the cell markup.
 * They are not part of the body's name and must not create new identities. */
export function parseCarsonGranicusArchive(html: string, seed: PublicMeetingSourceSeed): ArchiveMeetingDraft[] {
  const archiveUrl = "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2";
  const visibleCellText = (cell: string) => cellText(cell.replace(/<span\b[^>]*class=["'][^"']*\bvisuallyHidden\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ""));
  // The publisher separates Upcoming Events from its archive. Upcoming
  // table rows need not carry the archive's listingRow class. Only accept
  // additional rows linked to a specific Carson City event agenda.
  const upcoming = html.match(/<table\b[^>]*aria-labelledby=["']upcoming-events-heading["'][^>]*>([\s\S]*?)<\/table>/i)?.[1] ?? "";
  const rows = [...html.matchAll(/<tr class="listingRow">([\s\S]*?)<\/tr>/gi)];
  for (const row of upcoming.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    if (/^<tr class="listingRow">/i.test(row[0])) continue;
    const agendas = extractCellLinks(row[1], archiveUrl).filter(link => /\bagenda\b/i.test(link.label));
    if (/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&event_id=\d+$/i.test(agendas[0]?.href ?? "")) rows.push(row);
  }
  const mapped: Array<ArchiveMeetingDraft | null> = rows
    .map((match): ArchiveMeetingDraft | null => {
      const cells = parseCells(match[1]);
      if (cells.length < 3) return null;
      const publicBodyName = carsonCalendarName(visibleCellText(cells[0]));
      const dateText = visibleCellText(cells[1]);
      const day = nevadaMeetingDate(dateText);
      const time = day ? meetingTime(day, dateText) : null;
      const meetingDate = time?.meetingDate ?? null;
      if (!publicBodyName || !isMeetingDateInDiscoveryWindow(meetingDate)) {
        return null;
      }
      const links = cells.flatMap((cell) => extractCellLinks(cell, archiveUrl));
      const findLink = (pattern: RegExp) => links.find((link) => pattern.test(`${link.label} ${link.href}`))?.href ?? null;
      const agendaUrl = findLink(/\bagenda\b/i);
      const minutesUrl = findLink(/\bminutes?\b/i);
      const packetUrl = findLink(/\bpacket\b/i);
      const videoUrl = findLink(/\bvideo|mediaplayer\b/i);
      const sourceUrls = [...new Set([agendaUrl, minutesUrl, packetUrl, videoUrl, archiveUrl].filter((url): url is string => Boolean(url)))];
      const title = `${publicBodyName} - ${inferMeetingTypeFromTitle(publicBodyName)}`;
      const id = `meeting-${seed.id}-${slugify(publicBodyName)}-${meetingDate.slice(0, 10)}-${hashText(`${publicBodyName}:${meetingDate}:${sourceUrls.join("|")}`).slice(0, 8)}`;
      // Supplemental publications must not change the historical meeting ID.
      const alternatives = carsonMinutesOptions(match[1], agendaUrl).filter(url => !sourceUrls.includes(url));
      sourceUrls.push(...alternatives);
      return {
        id,
        sourceId: seed.id,
        publicBodyName,
        jurisdiction: seed.jurisdiction,
        level: seed.level,
        meetingDate,
        meetingTimeKnown: time!.meetingTimeKnown,
        ...(/\bcancell?ed\b/i.test(publicBodyName) ? { meetingStatus: "cancelled" as const } : {}),
        meetingType: inferMeetingTypeFromTitle(publicBodyName),
        title,
        agendaUrl,
        minutesUrl,
        packetUrl,
        videoUrl,
        sourceUrl: agendaUrl ?? minutesUrl ?? packetUrl ?? videoUrl ?? archiveUrl,
        sourceUrls,
        sourceDocumentCount: [agendaUrl, minutesUrl, packetUrl, videoUrl].filter(Boolean).length + alternatives.length,
        meetingSummary: minutesUrl
          ? "Listed on Carson City’s official calendar. Meeting minutes are available."
          : "Listed on Carson City’s official calendar.",
      } satisfies ArchiveMeetingDraft;
    });
  if (!mapped.length) throw new Error("Carson Granicus archive markup unavailable; access or layout needs review");
  return mapped.filter((draft): draft is ArchiveMeetingDraft => Boolean(draft));
}

async function discoverGenericHtmlArchive(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  const urls = [
    seed.meetingIndexUrl,
    seed.agendaArchiveUrl,
    seed.minutesArchiveUrl,
    seed.packetArchiveUrl,
    seed.sourceUrl,
  ].filter((url, index, urls): url is string => Boolean(url) && urls.indexOf(url) === index);
  const drafts = new Map<string, ArchiveMeetingDraft>();

  for (const url of urls.slice(0, 3)) {
    if (/primegov|boarddocs|legistar/i.test(url)) continue;
    let html = "";
    try {
      html = await fetchText(url);
    } catch {
      continue;
    }
    const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, "archive-indexes", `${seed.id}-${hashText(url).slice(0, 8)}.html`);
    await mkdir(path.dirname(absolutePublicMeetingPath(rawPath)), { recursive: true });
    await writeFile(absolutePublicMeetingPath(rawPath), html, "utf8");
    const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((match) => {
      const attrs = match[1];
      const label = cellText(match[2]);
      const href = absolutizeUrl(attrs.match(/\bhref=["']([^"']+)["']/i)?.[1], url);
      return href ? { label, href } : null;
    }).filter((link): link is { label: string; href: string } => Boolean(link));

    for (const link of links) {
      const dateText = link.label.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}\b/i)?.[0];
      const meetingDate = parseArchiveDate(dateText ?? link.label);
      if (!isMeetingDateInDiscoveryWindow(meetingDate)) continue;
      if (!/\bagenda|minutes?|packet|meeting|hearing|commission|board|council\b/i.test(`${link.label} ${link.href}`)) continue;
      const lower = `${link.label} ${link.href}`.toLowerCase();
      const existingKey = `${seed.id}:${meetingDate.slice(0, 10)}:${slugify(seed.name)}`;
      const existing = drafts.get(existingKey);
      const agendaUrl = lower.includes("agenda") ? link.href : existing?.agendaUrl ?? null;
      const minutesUrl = lower.includes("minute") ? link.href : existing?.minutesUrl ?? null;
      const packetUrl = lower.includes("packet") ? link.href : existing?.packetUrl ?? null;
      const sourceUrls = [...new Set([existing?.sourceUrls ?? [], link.href, url].flat().filter(Boolean) as string[])];
      drafts.set(existingKey, {
        id: `meeting-${seed.id}-${meetingDate.slice(0, 10)}-${hashText(existingKey).slice(0, 8)}`,
        sourceId: seed.id,
        publicBodyName: seed.name,
        jurisdiction: seed.jurisdiction,
        level: seed.level,
        meetingDate,
        meetingType: inferMeetingTypeFromTitle(link.label),
        title: `${seed.name} - ${inferMeetingTypeFromTitle(link.label)}`,
        agendaUrl,
        minutesUrl,
        packetUrl,
        videoUrl: existing?.videoUrl ?? seed.videoArchiveUrl ?? null,
        sourceUrl: agendaUrl ?? minutesUrl ?? packetUrl ?? link.href,
        sourceUrls,
        sourceDocumentCount: [agendaUrl, minutesUrl, packetUrl, existing?.videoUrl ?? seed.videoArchiveUrl ?? null].filter(Boolean).length,
        meetingSummary: `${seed.name} meeting record discovered from its official calendar or archive.`,
      });
    }
  }

  return [...drafts.values()];
}

async function discoverLegistarArchive(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  if (!seed.meetingIndexUrl) return [];
  const years = Array.from(
    { length: new Date().getFullYear() - 2024 + 2 },
    (_, index) => 2024 + index,
  );
  const drafts = new Map<string, ArchiveMeetingDraft>();

  for (const year of years) {
    const calendarUrl = `${seed.meetingIndexUrl.replace(/\/$/, "")}/Calendar.aspx?From=01/01/${year}&To=12/31/${year}`;
    const html = await fetchText(calendarUrl);
    const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, "archive-indexes", `${seed.id}-legistar-${year}.html`);
    await mkdir(path.dirname(absolutePublicMeetingPath(rawPath)), { recursive: true });
    await writeFile(absolutePublicMeetingPath(rawPath), html, "utf8");
    const rows = [...html.matchAll(/<tr\b[\s\S]*?MeetingDetail\.aspx[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
    for (const row of rows) {
      const text = cellText(row);
      const href = row.match(/href=["']([^"']*MeetingDetail\.aspx[^"']+)["']/i)?.[1];
      const detailUrl = absolutizeUrl(href, calendarUrl);
      const titleMatch = text.match(/\b(Board of County Commissioners|Concurrent Meeting|Truckee Meadows|Citizens Advisory Board|Planning Commission|[A-Z][A-Za-z /&-]+(?:Board|Commission|Committee|Council))\b/);
      const dateMatch = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},\s+20\d{2}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?/i);
      const meetingDate = parseArchiveDate(dateMatch?.[0] ?? text);
      if (!detailUrl || !isMeetingDateInDiscoveryWindow(meetingDate)) continue;
      const publicBodyName = titleMatch?.[0] ?? seed.name;
      let agendaUrl: string | null = null;
      let packetUrl: string | null = null;
      let minutesUrl: string | null = null;
      let videoUrl: string | null = null;
      let detailText = "";
      let accessibleUrl: string | null = null;
      try {
        const detail = await fetchText(detailUrl);
        detailText = cellText(detail);
        const detailLinks = extractCellLinks(detail, detailUrl);
        ({ agendaUrl, minutesUrl, packetUrl, accessibleUrl } = legistarMeetingDocuments(detailLinks, detailUrl, new URL(detailUrl).searchParams.get("ID") ?? ""));
        videoUrl = detailLinks.find((link) => /video|media/i.test(`${link.label} ${link.href}`))?.href ?? null;
      } catch {
        // Keep the meeting shell with the detail URL as source.
      }
      const sourceUrls = [...new Set([agendaUrl, accessibleUrl, minutesUrl, packetUrl, videoUrl, detailUrl].filter((url): url is string => Boolean(url)))];
      const id = `meeting-${seed.id}-${slugify(publicBodyName)}-${meetingDate.slice(0, 10)}-${hashText(`${detailUrl}:${meetingDate}`).slice(0, 8)}`;
      drafts.set(id, {
        id,
        sourceId: seed.id,
        publicBodyName,
        jurisdiction: seed.jurisdiction,
        level: seed.level,
        meetingDate,
        meetingType: inferMeetingTypeFromTitle(publicBodyName),
        title: `${publicBodyName} - ${inferMeetingTypeFromTitle(publicBodyName)}`,
        agendaUrl,
        minutesUrl,
        packetUrl,
        videoUrl,
        sourceUrl: detailUrl,
        sourceUrls,
        sourceDocumentCount: [agendaUrl, minutesUrl, packetUrl, videoUrl].filter(Boolean).length,
        meetingSummary: `${publicBodyName} meeting record discovered from the official Legistar calendar.${detailText ? ` ${summarizeText(detailText, 240)}` : ""}`,
      });
    }
  }

  if (seed.id === "washoe-county-commission") {
    const detailDrafts = await discoverWashoeLegistarDetailPages(seed);
    for (const draft of detailDrafts) drafts.set(draft.id, draft);
  }

  return [...drafts.values()];
}

async function discoverWashoeLegistarDetailPages(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  const verifiedDetailUrls = [
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=C076565D-0936-4546-9AB0-AB0314A3FEED&ID=1134961&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=2B4CAABF-0D0D-485A-846F-7F840DAA56D3&ID=1134970&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=8A2D1E74-23B0-4988-8954-B59EC06F0C53&ID=1134980&Options=info%7C&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?From=RSS&GUID=908642B6-423B-4517-92F4-6D129CADDCC5&ID=1134982",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=21C0127D-F86C-437C-86EA-A17D9692CF11&ID=1134988&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=DC096042-24D0-409A-BDBC-B942081FACD6&ID=1134990&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=AEDDA8BC-D21E-49F1-A52D-2CAF00679D0D&ID=1134991&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=8231C4C3-2F16-449F-8582-09821F36297E&ID=1134992&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=88A75381-7676-4B04-960C-891684394CCA&ID=1245061&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=10CF2148-E307-42F7-B138-8A22DAE05C7F&ID=1245064&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?From=RSS&GUID=15933512-43DE-4CB6-B1AB-6781D6AF42FF&ID=1245065",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=95260B24-2C6A-46FF-A868-1576786DEB36&ID=1245066&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=78C9A59F-AE47-45D5-A700-D1C8B6CCCA11&ID=1245075&Options=info%7C&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=E8B2C559-A10E-4E2F-946E-C3FC916409FE&ID=1245080&Options=info%7C&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=FFDD3420-F957-4B40-A60E-E852CD56D5C8&ID=1245081&Options=&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=6E9E0511-006E-4399-A4EC-5C8C7286692B&ID=1245085&Search=",
    "https://washoe-nv.legistar.com/MeetingDetail.aspx?GUID=E6A3DAF3-5735-4CFF-B40F-8727651BE849&ID=1347265&Search=",
  ];
  const drafts = new Map<string, ArchiveMeetingDraft>();

  for (const detailUrl of verifiedDetailUrls) {
      let html = "";
      try {
        html = await fetchText(detailUrl);
      } catch {
        continue;
      }
      const text = normalizeTextLines(stripHtml(html));
      if (!/\bMeeting Name:\s*Board of County Commissioners\b/i.test(text)) continue;
      const meetingDate = parseMeetingDateFromDetail(text);
      if (!isMeetingDateInDiscoveryWindow(meetingDate)) continue;
      const links = extractCellLinks(html, detailUrl);
      const { agendaUrl, accessibleUrl, minutesUrl, packetUrl } = legistarMeetingDocuments(links, detailUrl, new URL(detailUrl).searchParams.get("ID") ?? "");
      const videoUrl = pickDetailLink(links, /^Video$/i, /video|media/i);
      const itemHints = extractAgendaItemHintsFromDetail(text);
      const sourceUrls = [...new Set([agendaUrl, accessibleUrl, minutesUrl, packetUrl, videoUrl, detailUrl].filter((url): url is string => Boolean(url)))];
      const meetingType = /special/i.test(text) ? "Special meeting" : "Regular meeting";
      const draftId = `meeting-${seed.id}-board-of-county-commissioners-${meetingDate.slice(0, 10)}-${hashText(`${detailUrl}:${meetingDate}`).slice(0, 8)}`;
      drafts.set(draftId, {
        id: draftId,
        sourceId: seed.id,
        publicBodyName: "Board of County Commissioners",
        jurisdiction: seed.jurisdiction,
        level: seed.level,
        meetingDate,
        meetingType,
        title: `Board of County Commissioners - ${meetingType}`,
        agendaUrl,
        minutesUrl,
        packetUrl,
        videoUrl,
        sourceUrl: detailUrl,
        sourceUrls,
        sourceDocumentCount: sourceUrls.length,
        meetingSummary: `Washoe County Board of County Commissioners meeting imported from the official Legistar record with ${itemHints.length} agenda item records parsed.`,
        itemHints,
      });
  }

  return [...drafts.values()];
}

async function discoverNevadaLegislatureArchive(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  const urls = ["https://www.leg.state.nv.us/App/Calendar/A/"];
  const drafts = new Map<string, ArchiveMeetingDraft>();
  for (const url of urls) {
    const html = await fetchText(url);
    const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, "archive-indexes", `${seed.id}-calendar.html`);
    await mkdir(path.dirname(absolutePublicMeetingPath(rawPath)), { recursive: true });
    await writeFile(absolutePublicMeetingPath(rawPath), html, "utf8");
    const blocks = html.split(/<div class="BGazure fBold">/g).slice(1);
    for (const block of blocks) {
      const dateLabel = cellText(block.split(/<hr/i)[0] ?? "");
      const dayMatch = dateLabel.match(/\b[A-Z][a-z]+,\s+[A-Z][a-z]+\s+\d{1,2},\s+20\d{2}\b/);
      if (!dayMatch) continue;
      for (const row of block.matchAll(/<div class="row padTop padBottom">([\s\S]*?)(?=<div class="row padTop padBottom">|<div class='gradient'|$)/gi)) {
        const rowHtml = row[1];
        const time = cellText(rowHtml).match(/\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i)?.[0] ?? "8:30 AM";
        const meetingDate = parseArchiveDate(`${dayMatch[0]} - ${time}`);
        if (!isMeetingDateInDiscoveryWindow(meetingDate) || /\bcancelled\b/i.test(cellText(rowHtml))) continue;
        const links = extractCellLinks(rowHtml, url);
        const meetingLink = links.find((link) => /\/Meeting\/\d+/.test(link.href));
        if (!meetingLink) continue;
        const title = meetingLink.label || "Nevada Legislature meeting";
        const location = cellText(rowHtml).match(/Room [^.]+\.?/i)?.[0] ?? null;
        const id = `meeting-${seed.id}-${slugify(title)}-${meetingDate.slice(0, 10)}-${hashText(`${meetingLink.href}:${meetingDate}`).slice(0, 8)}`;
        drafts.set(id, {
          id,
          sourceId: seed.id,
          publicBodyName: title,
          jurisdiction: seed.jurisdiction,
          level: seed.level,
          meetingDate,
          meetingType: title.includes("Assembly") ? "Assembly committee meeting" : title.includes("Senate") ? "Senate committee meeting" : "Legislative committee meeting",
          title,
          agendaUrl: meetingLink.href,
          minutesUrl: null,
          packetUrl: null,
          videoUrl: seed.videoArchiveUrl ?? null,
          sourceUrl: meetingLink.href,
          sourceUrls: [...new Set([meetingLink.href, seed.videoArchiveUrl].filter(Boolean) as string[])],
          sourceDocumentCount: 1,
          meetingSummary: `Nevada legislative meeting discovered from the Legislature calendar.${location ? ` Location: ${location}` : ""}`,
        });
      }
    }
  }
  return [...drafts.values()];
}

async function discoverWashoeSchoolsArchive(seed: PublicMeetingSourceSeed): Promise<ArchiveMeetingDraft[]> {
  const years = Array.from(
    { length: new Date().getFullYear() - 2024 + 2 },
    (_, index) => 2024 + index,
  );
  const drafts = new Map<string, ArchiveMeetingDraft>();
  for (const year of years) {
    const url = `https://www.washoeschools.net/trustees/board-of-trustees/board-meeting-archive/${year}-board-archive`;
    let html = "";
    try {
      html = await fetchText(url);
    } catch {
      continue;
    }
    const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, "archive-indexes", `${seed.id}-${year}.html`);
    await mkdir(path.dirname(absolutePublicMeetingPath(rawPath)), { recursive: true });
    await writeFile(absolutePublicMeetingPath(rawPath), html, "utf8");
    const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
      .map((match) => {
        const href = absolutizeUrl(match[1].match(/\bhref=["']([^"']+)["']/i)?.[1], url);
        const label = cellText(match[2]);
        return href ? { href, label } : null;
      })
      .filter((link): link is { href: string; label: string } => Boolean(link))
      .filter((link) => /MeetingInformation\.aspx/i.test(link.href) && /\b\d{2}-\d{2}-20\d{2}\b/.test(link.label));
    for (const link of links) {
      const meetingDate = parseUsDate(link.label);
      if (!isMeetingDateInDiscoveryWindow(meetingDate)) continue;
      const meetingType = inferMeetingTypeFromTitle(link.label);
      const id = `meeting-${seed.id}-${meetingDate.slice(0, 10)}-${hashText(link.href).slice(0, 8)}`;
      drafts.set(id, {
        id,
        sourceId: seed.id,
        publicBodyName: seed.name,
        jurisdiction: seed.jurisdiction,
        level: seed.level,
        meetingDate,
        meetingType,
        title: `${seed.name} - ${meetingType}`,
        agendaUrl: link.href,
        minutesUrl: link.href,
        packetUrl: link.href,
        videoUrl: seed.videoArchiveUrl ?? null,
        sourceUrl: link.href,
        sourceUrls: [...new Set([link.href, seed.videoArchiveUrl].filter(Boolean) as string[])],
        sourceDocumentCount: 1,
        meetingSummary: `Washoe County School District Board meeting discovered from the official ${year} board calendar or archive.`,
      });
    }
  }
  return [...drafts.values()];
}

async function retainedPrimeGovEvidence(seed: PublicMeetingSourceSeed, previous: PublicMeetingRecord[], previousItems: PublicMeetingItemRecord[]) {
  const root = absolutePublicMeetingPath(`data/manual-sources/public-meetings/${seed.id}/metadata`);
  const topicSources = new Set(previousItems.filter((item) => item.source_local_path).map((item) => `${item.meeting_id}\n${item.source_local_path}`));
  const candidates = previous.filter((meeting) => meeting.id.startsWith(`meeting-manual-${seed.id}-`) || meeting.id.startsWith(`meeting-${seed.id}-`))
    .flatMap((meeting) => (meeting.source_local_paths ?? []).filter((sourcePath) => {
      const absolute = absolutePublicMeetingPath(sourcePath);
      return path.dirname(absolute) === root && path.extname(absolute).toLowerCase() === ".json";
    }).map((sourcePath) => ({ meetingId: meeting.id, sourcePath, primaryTopicSource: topicSources.has(`${meeting.id}\n${sourcePath}`) })));
  const evidence: RetainedPrimeGovEvidence[] = [];
  for (let start = 0; start < candidates.length; start += 20) {
    const results = await Promise.allSettled(candidates.slice(start, start + 20).map(async (candidate) => {
      const filePath = absolutePublicMeetingPath(candidate.sourcePath);
      const info = await lstat(filePath);
      if (!info.isFile() || info.size > 1024 * 1024) return null;
      return { ...candidate, payload: JSON.parse(await readFile(filePath, "utf8")) } satisfies RetainedPrimeGovEvidence;
    }));
    for (const result of results) if (result.status === "fulfilled" && result.value) evidence.push(result.value);
  }
  return evidence;
}

async function collectHistoricalArchiveMeetings(seeds: PublicMeetingSourceSeed[], previousItems: PublicMeetingItemRecord[]): Promise<ArchiveDiscoveryResult> {
  const drafts: ArchiveMeetingDraft[] = [];
  const errors: PublicMeetingIngestionReport["errors"] = [];
  const providerReports: PublicMeetingProviderReport[] = [];
  for (const seed of seeds.filter((entry) => entry.active)) {
    try {
      let providerDrafts: ArchiveMeetingDraft[] = [];
      let notes: string | null = null;
      if (seed.platformHints?.includes("discovery_only")) {
        notes = "Discovery registry only. Linked bodies and school/PTA calendars require source review before event import.";
      } else if (isNevadaPrioritySource(seed)) {
        const sourceWarnings: string[] = [];
        const previous = await readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_OUTPUT_FILES.meetings, []);
        const discovered = await discoverNevadaPriorityMeetings(seed, fetchText, new Date(), (warning) => sourceWarnings.push(warning));
        const retainedEvidence = discovered.some((meeting) => meeting.sourceMeetingId !== undefined) ? await retainedPrimeGovEvidence(seed, previous, previousItems) : [];
        providerDrafts = reconcilePriorityMeetingIdentities(discovered, previous, retainedEvidence).filter((draft) => isMeetingDateInDiscoveryWindow(draft.meetingDate));
        notes = sourceWarnings.length ? sourceWarnings.join(" ") : null;
      } else if (isNevadaAgencySource(seed)) {
        const sourceWarnings: string[] = [];
        const previous = await readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_OUTPUT_FILES.meetings, []);
        const retainedMinutes = new Set(previous.filter((meeting) => meeting.public_body_id.startsWith(`body-${seed.id}-`)).flatMap((meeting) => meeting.source_urls.filter((url) => /minutes/i.test(url))));
        providerDrafts = (await discoverNevadaAgencyMeetings(seed, fetchText, new Date(), (warning) => sourceWarnings.push(warning))).filter((draft) => isMeetingDateInDiscoveryWindow(draft.meetingDate)
          // Repair an already retained document's true historical date without expanding the general backfill window.
          || !!draft.minutesUrl && retainedMinutes.has(draft.minutesUrl));
        if (seed.id === "carson-city-school-district") sourceWarnings.unshift("Dated board meetings come from the official district page; actual agendas/minutes come from its publicly linked Drive folders. Legacy BoardDocs remains unparsed and is not counted as document coverage.");
        notes = sourceWarnings.length ? sourceWarnings.join(" ") : null;
      } else if (seed.id === "carson-city-board-of-supervisors") {
        const warnings: string[] = [];
        let available = 0;
        // A published calendar occurrence can precede its agenda/video archive.
        // Either source can fail without discarding records from the other.
        try { providerDrafts.push(...await discoverCarsonGranicusArchive(seed)); available++; }
        catch (error) { warnings.push(`Carson archive: ${error instanceof Error ? error.message : String(error)}`); }
        try { providerDrafts.push(...await discoverCarsonPublicCalendar(seed, fetchText, new Date(), warning => warnings.push(warning))); available++; }
        catch (error) { warnings.push(error instanceof Error ? error.message : String(error)); }
        const now = new Date();
        if (!providerDrafts.some(m => /\bBoard of Supervisors\b/i.test(m.publicBodyName) &&
            (m.meetingTimeKnown ? Date.parse(m.meetingDate) >= now.getTime() : civicEventDay(m.meetingDate)! >= civicEventDay(now)!))) {
          try {
            const html = await fetchText(NEVADA_NOTICES);
            if (!/subtoday-notice-item/i.test(html)) throw new Error("Missing public notice listings");
            const previous = await readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_PATHS.meetings, []);
            const notices = carsonSupervisorNotices(html, seed, previous, now);
            if (notices.length) {
              providerDrafts.push(...notices);
              available++;
            }
            warnings.push(`Nevada public notices added ${notices.length} Supervisors dates at ${NEVADA_NOTICES}.`);
          } catch (error) { warnings.push(`Nevada public notices unavailable. ${String(error)}`); }
        }
        if (!available) throw new Error(warnings.join(" "));
        notes = warnings.length ? warnings.join(" ") : null;
      } else if (seed.scraperType === "legistar") {
        providerDrafts = await discoverLegistarArchive(seed);
      } else if (seed.id === "nv-legislature") {
        providerDrafts = await discoverNevadaLegislatureArchive(seed);
      } else if (seed.id === "washoe-county-school-district") {
        providerDrafts = await discoverWashoeSchoolsArchive(seed);
      } else if (/primegov|boarddocs/i.test([seed.meetingIndexUrl, seed.agendaArchiveUrl, seed.sourceUrl].filter(Boolean).join(" "))) {
        notes = "Historical archive requires a JavaScript/API adapter; source registered but not parsed in this pass.";
      } else {
        providerDrafts = await discoverGenericHtmlArchive(seed);
      }
      drafts.push(...providerDrafts);
      providerReports.push(makeProviderReport(seed, providerDrafts, { supported: providerDrafts.length > 0, notes }));
    } catch (error) {
      errors.push({ document_id: seed.id, message: error instanceof Error ? error.message : String(error) });
      providerReports.push(makeProviderReport(seed, [], { supported: false, failures: 1, notes: error instanceof Error ? error.message : String(error) }));
    }
  }
  return { drafts: dedupeById(drafts), providerReports, errors };
}

function archiveDraftToMeeting(draft: ArchiveMeetingDraft): PublicMeetingRecord {
  const sourceUrls = [...new Set(draft.sourceUrls.filter(Boolean))];
  return {
    id: draft.id,
    public_body_id: archiveBodyId(draft.sourceId, draft.publicBodyName),
    meeting_date: draft.meetingDate,
    meeting_status: draft.meetingStatus,
    meeting_category: draft.meetingCategory,
    meeting_time_known: draft.meetingTimeKnown,
    meeting_alias_ids: draft.aliasMeetingIds,
    source_identity_evidence: draft.sourceIdentityEvidence,
    source_local_paths: draft.retainedMetadataPaths,
    location: draft.location,
    meeting_type: draft.meetingType,
    title: draft.title,
    agenda_url: draft.agendaUrl,
    minutes_url: draft.minutesUrl,
    packet_url: draft.packetUrl,
    video_url: draft.videoUrl,
    transcript_url: null,
    meeting_summary: draft.meetingSummary,
    key_actions: [],
    vote_results: [],
    source_document_count: draft.sourceDocumentCount,
    source_urls: sourceUrls,
    ingestion_status: draft.minutesUrl ? "needs_review" : "parsed",
    document_hashes: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

async function ensureOutputDirs() {
  await Promise.all([
    mkdir(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.importRoot), { recursive: true }),
    mkdir(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.uploadRoot), { recursive: true }),
    mkdir(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.rawRoot), { recursive: true }),
    mkdir(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.textRoot), { recursive: true }),
    mkdir(absolutePublicMeetingPath("data/generated"), { recursive: true }),
  ]);
}

function normalizeDocumentType(value: string | null | undefined, filePath?: string | null): PublicMeetingDocumentType {
  const normalized = normalizeWhitespace(value).toLowerCase().replace(/[\s-]+/g, "_");
  const allowed = new Set<PublicMeetingDocumentType>([
    "agenda",
    "minutes",
    "staff_report",
    "board_packet",
    "ordinance",
    "resolution",
    "consent_agenda",
    "public_comment",
    "transcript",
    "roll_call_vote",
    "attachment",
    "exhibit",
    "other",
  ]);
  if (allowed.has(normalized as PublicMeetingDocumentType)) return normalized as PublicMeetingDocumentType;
  const lower = `${filePath ?? ""} ${value ?? ""}`.toLowerCase();
  if (lower.includes("agenda")) return "agenda";
  if (lower.includes("minute")) return "minutes";
  if (lower.includes("staff")) return "staff_report";
  if (lower.includes("packet")) return "board_packet";
  if (lower.includes("ordinance")) return "ordinance";
  if (lower.includes("resolution")) return "resolution";
  if (lower.includes("comment")) return "public_comment";
  if (lower.includes("transcript")) return "transcript";
  if (lower.includes("vote")) return "roll_call_vote";
  return "other";
}

function normalizeManifestEntry(raw: Record<string, unknown>, fallbackId: string): PublicMeetingImportDocument {
  const stringValue = (key: string) => {
    const value = raw[key];
    return typeof value === "string" ? normalizeWhitespace(value) || null : value == null ? null : normalizeWhitespace(String(value)) || null;
  };
  const localFilePath = stringValue("local_file_path") ?? stringValue("localFilePath");
  return {
    id: stringValue("id") ?? stringValue("document_id") ?? fallbackId,
    source_id: stringValue("source_id") ?? stringValue("sourceId"),
    public_body_id: stringValue("public_body_id") ?? stringValue("publicBodyId"),
    public_body_name: stringValue("public_body_name") ?? stringValue("publicBodyName") ?? stringValue("body_name"),
    meeting_date: stringValue("meeting_date") ?? stringValue("meetingDate"),
    meeting_type: stringValue("meeting_type") ?? stringValue("meetingType"),
    title: stringValue("title"),
    document_type: normalizeDocumentType(stringValue("document_type") ?? stringValue("documentType"), localFilePath),
    local_file_path: localFilePath,
    source_url: safeUrl(stringValue("source_url") ?? stringValue("sourceUrl")),
    agenda_url: safeUrl(stringValue("agenda_url") ?? stringValue("agendaUrl")),
    minutes_url: safeUrl(stringValue("minutes_url") ?? stringValue("minutesUrl")),
    packet_url: safeUrl(stringValue("packet_url") ?? stringValue("packetUrl")),
    video_url: safeUrl(stringValue("video_url") ?? stringValue("videoUrl")),
    transcript_url: safeUrl(stringValue("transcript_url") ?? stringValue("transcriptUrl")),
    notes: stringValue("notes"),
  };
}

async function listFilesRecursive(relativeDir: string): Promise<string[]> {
  const root = absolutePublicMeetingPath(relativeDir);
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(relativePath)));
    } else {
      files.push(relativePath);
    }
  }
  return files;
}

async function collectManualDocuments(): Promise<PublicMeetingImportDocument[]> {
  const manifest = await readJsonFile<unknown>(PUBLIC_MEETING_PATHS.importManifest, []);
  const manifestEntries = Array.isArray(manifest) ? manifest : typeof manifest === "object" && manifest && "documents" in manifest ? (manifest as { documents?: unknown[] }).documents ?? [] : [];
  const normalizedManifestEntries = manifestEntries
    .filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    .map((entry, index) => normalizeManifestEntry(entry, `manifest-${index + 1}`));
  const manifestLocalPaths = new Set(normalizedManifestEntries.map((entry) => entry.local_file_path).filter(Boolean));
  const discoveredFiles = (await listFilesRecursive(PUBLIC_MEETING_PATHS.importRoot))
    .filter((file) => SUPPORTED_EXTENSIONS.has(path.extname(file).toLowerCase()))
    .filter((file) => !MANIFEST_NAMES.has(path.basename(file).toLowerCase()))
    .filter((file) => !manifestLocalPaths.has(file));
  const discoveredEntries = discoveredFiles.map((file) => ({
    id: `file-${slugify(file)}-${hashText(file).slice(0, 8)}`,
    source_id: null,
    public_body_id: null,
    public_body_name: null,
    meeting_date: inferDateFromText(file),
    meeting_type: null,
    title: path.basename(file, path.extname(file)).replace(/[_-]+/g, " "),
    document_type: normalizeDocumentType(null, file),
    local_file_path: file,
    source_url: null,
    agenda_url: null,
    minutes_url: null,
    packet_url: null,
    video_url: null,
    transcript_url: null,
    notes: "Discovered from meeting-records import directory without manifest metadata.",
  }));
  return [...normalizedManifestEntries, ...discoveredEntries];
}

async function extractPdfText(buffer: Buffer) {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: buffer });
  const result = await parser.getText();
  await parser.destroy();
  return normalizeTextLines(result.text ?? "");
}

async function extractDocumentText(document: PublicMeetingImportDocument, bodiesById: Map<string, PublicBodyRecord>, bodiesBySeedId: Map<string, PublicBodyRecord>): Promise<ExtractedDocument> {
  const body =
    (document.public_body_id ? bodiesById.get(document.public_body_id) : null) ??
    (document.source_id ? bodiesBySeedId.get(document.source_id) : null) ??
    null;
  if (!document.local_file_path) {
    return {
      importDocument: document,
      body,
      text: "",
      hash: null,
      cachedTextPath: null,
      rawPath: null,
      method: "manual_review",
      status: "needs_review",
      error: "Document has no local_file_path. Add a file or source crawler before parsing.",
    };
  }
  const absolutePath = absolutePublicMeetingPath(document.local_file_path);
  if (!existsSync(absolutePath)) {
    return {
      importDocument: document,
      body,
      text: "",
      hash: null,
      cachedTextPath: null,
      rawPath: null,
      method: "manual_review",
      status: "error",
      error: `Local file not found: ${document.local_file_path}`,
    };
  }
  const buffer = await readFile(absolutePath);
  const hash = hashBuffer(buffer);
  const extension = path.extname(document.local_file_path).toLowerCase();
  const rawPath = path.join(PUBLIC_MEETING_PATHS.rawRoot, `${hash}${extension || ".bin"}`);
  let text = "";
  let method: PublicMeetingExtractionMethod = "unsupported";
  try {
    if (extension === ".pdf") {
      text = await extractPdfText(buffer);
      method = text.length >= 120 ? "pdf_text" : "ocr_needed";
    } else if (extension === ".html" || extension === ".htm") {
      text = stripHtml(buffer.toString("utf8"));
      method = "html_text";
    } else if (extension === ".txt" || extension === ".text") {
      text = normalizeTextLines(buffer.toString("utf8"));
      method = "plain_text";
    }
  } catch (error) {
    return {
      importDocument: document,
      body,
      text: "",
      hash,
      cachedTextPath: null,
      rawPath,
      method: "manual_review",
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  await copyFile(absolutePath, absolutePublicMeetingPath(rawPath)).catch(() => undefined);
  const cachedTextPath = text ? path.join(PUBLIC_MEETING_PATHS.textRoot, `${hash}.txt`) : null;
  if (cachedTextPath) await writeFile(absolutePublicMeetingPath(cachedTextPath), `${text}\n`, "utf8");
  return {
    importDocument: document,
    body,
    text,
    hash,
    cachedTextPath,
    rawPath,
    method,
    status: text ? "text_extracted" : method === "ocr_needed" ? "needs_review" : "error",
    error: text ? null : method === "ocr_needed" ? "PDF appears to need OCR before parsing." : "No extractable text found.",
  };
}

function inferDateFromText(value: string | null | undefined) {
  const text = String(value ?? "");
  const iso = text.match(/\b(20\d{2})[-_/](0?[1-9]|1[0-2])[-_/](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = text.match(/\b(0?[1-9]|1[0-2])[-_/](0?[1-9]|[12]\d|3[01])[-_/](20\d{2})\b/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return null;
}

function buildMeeting(extracted: ExtractedDocument): PublicMeetingRecord {
  const document = extracted.importDocument;
  const bodyId = extracted.body?.id ?? document.public_body_id ?? "body-unmatched";
  const meetingDate = document.meeting_date ?? inferDateFromText(document.title) ?? inferDateFromText(document.local_file_path);
  const meetingType = document.meeting_type ?? (document.document_type === "minutes" ? "Regular meeting" : null);
  const sourceUrls = [
    document.source_url,
    document.agenda_url,
    document.minutes_url,
    document.packet_url,
    document.video_url,
    document.transcript_url,
  ].filter((url): url is string => Boolean(url));
  const title =
    document.title ??
    [extracted.body?.name ?? document.public_body_name ?? "Public meeting", meetingType, meetingDate].filter(Boolean).join(" - ");
  const id = `meeting-${slugify(`${bodyId}-${meetingDate ?? "undated"}-${meetingType ?? document.document_type}-${title}`)}-${hashText(`${bodyId}:${meetingDate}:${title}`).slice(0, 8)}`;
  return {
    id,
    public_body_id: bodyId,
    meeting_date: meetingDate,
    meeting_type: meetingType,
    title,
    agenda_url: document.agenda_url ?? (document.document_type === "agenda" ? document.source_url : null),
    minutes_url: document.minutes_url ?? (document.document_type === "minutes" ? document.source_url : null),
    packet_url: document.packet_url ?? (document.document_type === "board_packet" ? document.source_url : null),
    video_url: document.video_url,
    transcript_url: document.transcript_url ?? (document.document_type === "transcript" ? document.source_url : null),
    meeting_summary: extracted.text ? summarizeText(extracted.text, 900) : null,
    key_actions: [],
    vote_results: [],
    source_document_count: sourceUrls.length,
    source_urls: sourceUrls,
    ingestion_status: extracted.text ? "parsed" : extracted.status,
    document_hashes: extracted.hash ? [extracted.hash] : [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function splitMeetingItems(text: string, method: PublicMeetingExtractionMethod, titleText = text, boundedAgenda = false, firstPage: number | null = null): ParsedItemDraft[] {
  // Number the original lines before whitespace normalization removes page
  // breaks. Blank pages still advance the physical PDF page number.
  const lines: string[] = [];
  const titleLines: string[] = [];
  const pages: (number | null)[] = [];
  const rawLines = (value: string) => value.replace(/\r\n?/g, "\n").replace(/\f/g, "\n\f\n").split("\n");
  const titles = rawLines(titleText);
  let page = firstPage;
  rawLines(text).forEach((raw, index) => {
    if (raw === "\f" && page !== null) page++;
    const line = normalizeWhitespace(raw);
    if (!line && !lines.at(-1)) return;
    lines.push(line);
    titleLines.push(cleanMeetingText(titles[index] || line));
    pages.push(page);
  });
  const civicHeading = /^(?:public comment|call (?:the meeting )?to order|roll call|adjournment|consideration|consider|discussion|review|approval|adoption|presentation|research|questions for|future meetings|member introduction|transfers of interest|hearing on (?:the )?summary suspension|status check|(?:three|3)[\s\-\u2010-\u2015]month status update|license agreement|consent (?:agenda|calendar)|action items?|staff reports?|board reports?|committee reports?|financial reports?|budget|new business|old business|public hearing|ordinance|resolution|approve|adopt|authorize|appoint|amend|accept|award|receive|recess)\b/i;
  type Heading = { index: number; endIndex?: number; number: string | null; family: "roman" | "numeric" | "alpha" | "named"; ordinal: number; title: string; meaningful: boolean };
  const romanValue = (value: string) => [...value].reduce((sum, letter, index, all) => {
    const values: Record<string, number> = { I: 1, V: 5, X: 10 };
    return sum + (values[letter] < (values[all[index + 1]] ?? 0) ? -values[letter] : values[letter]);
  }, 0);
  const headings: Heading[] = [];
  const headingPattern = /^(?:[Ii]tem\s+)?(?:(\d{1,3}\.[a-zA-Z])[.)]?|(\d{1,3}[a-z]?|[IVX]{1,6}|[A-Z])[.)])(?:\s+(.+))?$/;
  const nextHeading = (line: string) => headingPattern.test(line) || /^[A-Za-z]+[.)](?:\s|$)/.test(line);
  const actionPrefix = /^(?:[A-Z]{2,6}-\d{4}-\d+\s+)?for (?:possible action|discussion only(?: \(no action\))?)\s*(?::\s*|to\s+)/i;
  for (let index = 0; index < lines.length; index += 1) {
    const line = titleLines[index];
    const numbered = line.match(headingPattern);
    let family: Heading["family"] = "named";
    let number: string | null = null;
    let ordinal = 0;
    let content = line;
    if (numbered) {
      number = numbered[1]?.toLowerCase() ?? numbered[2]; content = numbered[3] ?? "";
      family = /^\d/.test(number) ? "numeric" : /^(?:X{0,3})(?:IX|IV|V?I{0,3})$/.test(number) ? "roman" : "alpha";
      ordinal = family === "numeric" ? parseInt(number, 10) : family === "roman" ? romanValue(number) : number.charCodeAt(0) - 64;
    } else if (!/^(?:agenda item|public hearing|ordinance|resolution|consent agenda|new business|old business|action item)\b/i.test(line)) continue;
    let next = index + 1;
    while (!content && next < lines.length && !lines[next]) next += 1;
    if (!content && next < lines.length && !nextHeading(titleLines[next])) content = titleLines[next++];
    // Agenda headings commonly wrap across a presenter column. A nearby
    // explicit action/discussion marker or list-introducing colon bounds the
    // title; otherwise retain the conservative general wrapping rule below.
    if (/^(?:discussion|presentation)\b/i.test(content) && !/for (?:possible action|discussion only|information only)/i.test(content)) {
      const continuation: string[] = [];
      for (let cursor = next; cursor < Math.min(lines.length, next + 7); cursor++) {
        const line = titleLines[cursor];
        if (!line) continue;
        if (nextHeading(line) || /^(?:[•*]|Motion\b|Moved\b|Seconded\b|The board\b|The committee\b)/i.test(line)) break;
        continuation.push(line);
        if (/for (?:possible action|discussion only|information only)|:\s*$/i.test(line)) {
          if ([content, ...continuation].join(" ").length <= 420) { content += ` ${continuation.join(" ")}`; next = cursor + 1; }
          break;
        }
      }
    }
    // Join wrapped headings, preserving the original lines separately in sourceText.
    for (let count = 0; count < 4 && next < lines.length; next += 1) {
      const following = titleLines[next];
      if (!following) continue;
      if (nextHeading(following) || /^(?:Chair|Commissioner|Member|There|The board|The committee|Motion|Moved|Seconded|Carson City Consolidated Municipality|Notice to the public|Click here)\b/i.test(following)) break;
      const unfinished = /\b(?:of|the|and|on|in|for|to|from|by|with|Meeting)\s*$/i.test(content) || (content.includes("(") && !content.includes(")"));
      if (!unfinished && !/^\(for (?:possible action|discussion only)\)/i.test(following)) break;
      if (content.length + following.length > 360) break;
      content += ` ${following}`; count += 1;
    }
    // Department headings and long single-line HTML proposals must still
    // terminate the previous item. An agenda marker alone is not a proposal.
    if (family !== "numeric" && (content.length < 6 || content.length > 420)) continue;
    const marked = boundedAgenda && actionPrefix.test(content);
    // A joint agenda's next board label belongs to neither the departing
    // board's adjournment nor an action. Keep the original excerpt and ID.
    const endIndex = marked && /^for possible action:\s*(?:to )?adjourn(?:ment)?\b/i.test(content) ? next : undefined;
    if (marked && endIndex === undefined) {
      for (; next < titleLines.length && content.length < 360; next++) {
        const continuation = titleLines[next];
        if (!continuation || nextHeading(continuation) || /[.!?)]$/.test(content)
          || /^(?:click here|--|page \d|notice to the public|staff report|(?:the )?public is invited|\d+$)/i.test(continuation)) break;
        content += ' ' + continuation;
      }
    }
    const meaningful = civicHeading.test(content) || (marked && content.replace(actionPrefix, "").length >= 12);
    // A person's initial (for example L. Kristopher Rath) is never an agenda heading.
    if (family === "alpha" && !meaningful) continue;
    headings.push({ index, endIndex, number, family, ordinal, title: number ? `${number}. ${content}` : content, meaningful });
  }
  const ordered = (family: Heading["family"]) => {
    const rows = headings.filter((heading) => heading.family === family);
    return rows.length >= 2 && rows.some((heading, index) => index > 0 && heading.ordinal === rows[index - 1].ordinal + 1);
  };
  // Top-level Roman sections own their alphabetic/numeric discussion bullets.
  const family = boundedAgenda ? "numeric" : (["roman", "numeric", "alpha"] as const).find(ordered);
  const selected = headings.filter((heading) => family ? heading.family === family : heading.family === "named" || heading.meaningful);
  const seen = new Set<string>();
  const held = new Set<string>();
  let parent: string | null = null;
  let childIndex = 0;
  for (const { number } of selected) {
    if (!number) continue;
    if (seen.has(number)) held.add(number);
    seen.add(number);
    if (!number.includes(".")) { parent = number; childIndex = 0; continue; }
    const [prefix, child] = number.split(".");
    // Never summarize several proposals as a single department-level action.
    held.add(prefix);
    if (!boundedAgenda || parent !== prefix || child.charCodeAt(0) - 97 !== childIndex++) held.add(number);
  }
  const drafts: ParsedItemDraft[] = selected.slice(0, 120).map((heading, index) => ({
    itemNumber: heading.number,
    title: summarizeText(heading.title, 360),
    sourceText: lines.slice(heading.index, heading.endIndex ?? selected[index + 1]?.index ?? lines.length).join("\n").trim(),
    sourcePage: pages[heading.index],
    confidence: method === "ocr_needed" ? 0.25 : 0.64,
    validatedHeading: Boolean(family && heading.meaningful && heading.number && !held.has(heading.number)),
  }));
  if (!drafts.length && normalizeWhitespace(text).length > 120) {
    drafts.push({
      itemNumber: null,
      title: "Document review needed",
      sourceText: normalizeTextLines(text),
      confidence: method === "ocr_needed" ? 0.2 : 0.34,
    });
  }

  return drafts.slice(0, 120);
}

function inferItemType(text: string): MeetingItemType {
  const value = text.toLowerCase();
  if (/\bclosed session|executive session\b/.test(value)) return "closed_session";
  if (/\bpublic comment\b/.test(value)) return "public_comment";
  if (/\bconsent agenda|consent item\b/.test(value)) return "consent";
  if (/\bpublic hearing\b/.test(value)) return "public_hearing";
  if (/\bord(inance)?\b/.test(value)) return "ordinance";
  if (/\bresolution\b/.test(value)) return "resolution";
  if (/\bpresentation|proclamation|recognition\b/.test(value)) return "presentation";
  if (/\b(approve|adopt|authorize|award|accept|amend|contract|agreement|appoint|purchase|expenditure|not to exceed)\b/.test(value)) return "action";
  return "other";
}

function extractStaffRecommendation(text: string) {
  const match = text.match(/\b(?:staff\s+recommend(?:s|ation)?|recommendation)\s*[:\-]\s*([^.\n]+(?:\.[^.\n]+)?)/i);
  return match ? summarizeText(match[1], 360) : null;
}

function extractFiscalImpact(text: string) {
  const fiscal = text.match(/\b(?:fiscal|financial|budget)\s+impact\s*[:\-]\s*([^.\n]+(?:\.[^.\n]+)?)/i);
  if (fiscal) return summarizeText(fiscal[1], 360);
  const dollars = text.match(/(?:not\s+to\s+exceed|amount\s+of|contract\s+for|grant\s+of|expenditure\s+of)?\s*(\$[0-9][0-9,]*(?:\.\d{2})?)([^.\n]{0,160})/i);
  return dollars ? summarizeText(`${dollars[1]}${dollars[2] ?? ""}`, 360) : null;
}

function buildItems(meeting: PublicMeetingRecord, extracted: ExtractedDocument, drafts = splitMeetingItems(extracted.text, extracted.method)): PublicMeetingItemRecord[] {
  return drafts.map((draft, index) => {
    const itemType = inferItemType(draft.sourceText);
    const id = `item-${meeting.id}-${draft.itemNumber ?? index + 1}-${hashText(draft.sourceText).slice(0, 10)}`;
    const translation = extractPlainLanguage(draft.title, draft.sourceText);
    return {
      id,
      meeting_id: meeting.id,
      item_number: draft.itemNumber,
      title: draft.title,
      description: summarizeText(draft.sourceText, 520),
      one_sentence_summary: translation.oneSentenceSummary,
      plain_english_explanation: translation.plainEnglishExplanation,
      why_it_matters: translation.whyItMatters,
      affected_groups: translation.affectedGroups,
      financial_impact: translation.financialImpact,
      vote_outcome: translation.voteOutcome,
      related_official_names: extractOfficialNames(draft.sourceText),
      related_organization_names: extractOrganizationNames(draft.sourceText),
      agenda_section: null,
      item_type: itemType,
      staff_recommendation: extractStaffRecommendation(draft.sourceText),
      fiscal_impact_summary: extractFiscalImpact(draft.sourceText),
      policy_area: inferPolicyArea(draft.sourceText),
      source_page: draft.sourcePage ?? null,
      source_text: draft.sourceText,
      source_url: extracted.importDocument.source_url ?? meeting.source_urls[0] ?? null,
      source_document_hash: extracted.hash,
      cached_text_path: extracted.cachedTextPath,
      confidence_score: Number(draft.confidence.toFixed(2)),
    };
  });
}

/** Parse evidence using its existing meeting identity; never manufacture an event from a document. */
export const CACHED_MEETING_TOPIC_PARSER_VERSION = 9;

export function isSpecificMeetingDocumentUrl(value: string | null): boolean {
  try {
    const url = new URL(value ?? "");
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return false;
    if (/\.(?:pdf|docx?|txt)$/i.test(url.pathname)) return true;
    if (/\/document\/\d+(?:\/|$)/i.test(url.pathname)) return true;
    if (/\/Public\/CompiledDocument$/i.test(url.pathname)) return ["meetingTemplateId", "compiledMeetingDocumentFileId"].some((key) => /^\d+$/.test(url.searchParams.get(key) ?? ""));
    if (/\/Documents\/ViewAgenda$/i.test(url.pathname)) return /^\d+$/.test(url.searchParams.get("meetingId") ?? "") && /^[12]$/.test(url.searchParams.get("doctype") ?? "");
    if (/\/AgendaViewer\.php$/i.test(url.pathname)) return ["event_id", "clip_id"].some((key) => /^\d+$/.test(url.searchParams.get(key) ?? ""));
    if (/\/MinutesViewer\.php$/i.test(url.pathname)) return /^\d+$/.test(url.searchParams.get("clip_id") ?? "") && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(url.searchParams.get("doc_id") ?? "");
    if (/\/View\.ashx$/i.test(url.pathname)) {
      if (url.searchParams.getAll("ID").length !== 1 || url.searchParams.getAll("M").length !== 1
        || !/^\d+$/.test(url.searchParams.get("ID") ?? "")) return false;
      const mode = url.searchParams.get("M")?.toUpperCase() ?? "";
      return /^[AMF]$/.test(mode) || (mode === "AADA" && url.hostname.endsWith(".legistar.com"));
    }
    if (url.hostname === "drive.google.com") return /^\/file\/d\/[\w-]+\//.test(url.pathname) || url.pathname === "/uc" && /^[\w-]+$/.test(url.searchParams.get("id") ?? "");
    return false;
  } catch { return false; }
}

/** Restore a citation only when the downloaded bytes and meeting/document provenance agree. */
export function resolveCachedMeetingDocumentUrl(input: {
  meeting: Pick<PublicMeetingRecord, "id" | "meeting_alias_ids" | "agenda_url" | "minutes_url" | "packet_url">;
  documentId: string; documentType: string; sourceHash: string; sourceUrl: string | null;
  documents: ReadonlyArray<{ id: string; meetingId: string; documentType: string; sourceUrl: string | null; provenance?: Array<{ meetingId: string }> }>;
  cache: ReadonlyArray<{ documentId: string; contentHash: string }>;
}): string | null {
  if (!/^[a-f\d]{64}$/i.test(input.sourceHash)) return null;
  const meetingIds = new Set([input.meeting.id, ...(input.meeting.meeting_alias_ids ?? [])]);
  const hashes = new Map(input.cache.map((record) => [record.documentId, record.contentHash]));
  const kind = (value: string) => value === "board_packet" ? "packet" : value;
  const candidates = input.documents.filter((record) =>
    (meetingIds.has(record.meetingId) || record.provenance?.some((entry) => meetingIds.has(entry.meetingId)))
    && kind(record.documentType) === kind(input.documentType) && hashes.get(record.id) === input.sourceHash
    && isSpecificMeetingDocumentUrl(record.sourceUrl));
  const urls = [...new Set(candidates.map((record) => record.sourceUrl!))];
  const primary = input.documentType === "minutes" ? input.meeting.minutes_url : kind(input.documentType) === "packet" ? input.meeting.packet_url : input.meeting.agenda_url;
  if (primary && urls.includes(primary)) return primary;
  if (input.sourceUrl && urls.includes(input.sourceUrl)) return input.sourceUrl;
  const ownDocument = candidates.find((record) => record.id === input.documentId);
  return ownDocument?.sourceUrl ?? (urls.length === 1 ? urls[0] : null);
}

export function parseCachedPublicMeetingDocument(input: {
  meeting: PublicMeetingRecord; body: PublicBodyRecord | null; documentId: string;
  documentType: "agenda" | "minutes" | "board_packet"; text: string; sourceUrl: string | null;
  sourceHash: string; textPath: string; sourcePath: string | null; ocr: boolean;
  pdfPageCount?: number | null;
}): PublicMeetingItemRecord[] {
  const document: PublicMeetingImportDocument = {
    id: input.documentId, source_id: input.body?.seed_source_id ?? null, public_body_id: input.meeting.public_body_id,
    public_body_name: input.body?.name ?? null, meeting_date: input.meeting.meeting_date, meeting_type: input.meeting.meeting_type,
    title: input.meeting.title, document_type: input.documentType, local_file_path: input.sourcePath, source_url: input.sourceUrl,
    agenda_url: input.meeting.agenda_url, minutes_url: input.meeting.minutes_url, packet_url: input.meeting.packet_url,
    video_url: input.meeting.video_url, transcript_url: input.meeting.transcript_url, notes: null,
  };
  const nativeAgenda = !input.ocr && input.documentType !== "minutes";
  const range = nativeAgenda ? nativeAgendaRange(input.text) : null;
  const text = range?.text ?? input.text;
  const titleText = nativeAgenda ? agendaTitleText(text) : text;
  const firstPage = !input.ocr && verifiedPdfPageCount(input.text, input.pdfPageCount) ? range?.firstPage ?? 1 : null;
  const drafts = splitMeetingItems(text, input.ocr ? "ocr_needed" : "plain_text", titleText, !!range, firstPage);
  const nativeEvidence = !input.ocr && (input.documentType !== "board_packet" || !!range)
    && !meetingTextConflict(input.text, input.meeting.meeting_date, input.documentType)
    && isSpecificMeetingDocumentUrl(input.sourceUrl) && /^[a-f\d]{64}$/i.test(input.sourceHash) && Boolean(input.textPath.trim());
  return buildItems(input.meeting, { importDocument: document, body: input.body, text: input.text, hash: input.sourceHash,
    cachedTextPath: input.textPath, rawPath: input.sourcePath, method: "plain_text", status: "needs_review", error: null }, drafts)
    .map((item, index): PublicMeetingItemRecord => {
      const eligible = nativeEvidence && drafts[index].validatedHeading;
      const status = eligible ? "source_excerpt" : "needs_review";
      return {
        ...item, source_method: "automated_archive", source_local_path: input.sourcePath,
        source_url: input.sourceUrl, source_document_type: input.documentType,
        parser_status: status, roll_call_status: "needs_roll_call_review",
        // Proposed agenda language, or a sentence mentioning an older approval, is not a new decision.
        // The evidence review/result parser handles decisions separately; this step creates topics only.
        vote_outcome: null, related_official_names: [], related_organization_names: [],
        ...meetingItemSummaryFields({ ...item, parser_status: status }, input.documentType), affected_groups: [],
        financial_impact: null, fiscal_impact_summary: null, staff_recommendation: null,
        confidence_score: eligible ? 0.72 : Math.min(item.confidence_score, input.ocr ? 0.48 : 0.64),
      };
    });
}

function buildArchiveItems(meeting: PublicMeetingRecord, draft: ArchiveMeetingDraft): PublicMeetingItemRecord[] {
  const hints = draft.itemHints ?? [];
  if (!hints.length) return [];

  return hints.slice(0, 80).map((hint, index) => {
    const sourceText = hint.sourceText || hint.title;
    const itemType = inferItemType(sourceText);
    const translation = extractPlainLanguage(hint.title, sourceText);
    return {
      id: `item-${meeting.id}-${hint.itemNumber ?? index + 1}-${hashText(sourceText).slice(0, 10)}`,
      meeting_id: meeting.id,
      item_number: hint.itemNumber,
      title: hint.title,
      description: summarizeText(sourceText, 520),
      one_sentence_summary: translation.oneSentenceSummary,
      plain_english_explanation: translation.plainEnglishExplanation,
      why_it_matters: translation.whyItMatters,
      affected_groups: translation.affectedGroups,
      financial_impact: translation.financialImpact,
      vote_outcome: translation.voteOutcome,
      related_official_names: extractOfficialNames(sourceText),
      related_organization_names: extractOrganizationNames(sourceText),
      agenda_section: null,
      item_type: itemType,
      staff_recommendation: extractStaffRecommendation(sourceText),
      fiscal_impact_summary: extractFiscalImpact(sourceText),
      policy_area: inferPolicyArea(sourceText),
      source_page: null,
      source_text: sourceText,
      source_url: draft.agendaUrl ?? draft.minutesUrl ?? draft.sourceUrl,
      source_document_hash: null,
      cached_text_path: null,
      confidence_score: Number(hint.confidence.toFixed(2)),
    };
  });
}

function normalizeVoteChoice(value: string): VoteChoice {
  const normalized = value.toLowerCase();
  if (["yes", "yea", "aye", "ayes", "approved"].includes(normalized)) return "yes";
  if (["no", "nay", "nays"].includes(normalized)) return "no";
  if (normalized.startsWith("abstain")) return "abstain";
  if (normalized.startsWith("absent")) return "absent";
  if (normalized.startsWith("recus")) return "recused";
  return "unknown";
}

function extractMotion(text: string) {
  const motion = text.match(/\bmotion\s+(?:made\s+)?(?:by\s+[^.:\n]+)?(?:to|for)?\s*([^.\n]+)\./i);
  return motion ? summarizeText(motion[0], 360) : null;
}

function extractVoteResult(text: string) {
  const result = text.match(/\b(motion\s+(?:carried|passed|failed)|approved|adopted|denied|continued)\b[^.\n]*/i);
  return result ? summarizeText(result[0], 220) : null;
}

function buildVotesForItem(item: PublicMeetingItemRecord): VoteRecord[] {
  const lines = item.source_text.split(/\n|;/).map(normalizeWhitespace).filter(Boolean);
  const votes: VoteRecord[] = [];
  const votePattern = /^([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,4})\s*[:\-]\s*(yes|yea|aye|no|nay|abstain(?:ed)?|absent|recused|unknown)\b/i;
  for (const line of lines) {
    const match = line.match(votePattern);
    if (!match) continue;
    const officialName = normalizeWhitespace(match[1]);
    if (!officialName || /^(motion|vote|result|staff|public)$/i.test(officialName)) continue;
    votes.push({
      id: `vote-${item.id}-${slugify(officialName)}-${votes.length + 1}`,
      meeting_item_id: item.id,
      official_id: null,
      official_name: officialName,
      motion: extractMotion(item.source_text),
      vote: normalizeVoteChoice(match[2]),
      result: extractVoteResult(item.source_text),
      vote_text: line,
      confidence_score: 0.72,
      source_url: item.source_url,
      source_page: item.source_page,
    });
  }
  return votes;
}

function isQuestionEligible(item: PublicMeetingItemRecord) {
  if (item.confidence_score < 0.5) return false;
  if (["presentation", "public_comment", "closed_session", "other"].includes(item.item_type)) return false;
  if (item.item_type === "consent" && !/\b(separate|individual|pulled)\b/i.test(item.source_text)) return false;
  return /\b(approve|adopt|authorize|award|accept|amend|contract|agreement|appoint|purchase|expenditure|not to exceed|ordinance|resolution)\b/i.test(item.source_text);
}

function questionVerb(item: PublicMeetingItemRecord) {
  if (item.item_type === "ordinance") return "adopt";
  if (item.item_type === "resolution") return "approve";
  if (/\bauthoriz/.test(item.source_text.toLowerCase())) return "authorize";
  if (/\baward\b/.test(item.source_text.toLowerCase())) return "award";
  return "approve";
}

function buildCitizenQuestion(item: PublicMeetingItemRecord, meeting: PublicMeetingRecord, body: PublicBodyRecord | null): CitizenVoteQuestionRecord | null {
  if (!isQuestionEligible(item)) return null;
  const action = item.title.replace(/^(?:item\s+)?(?:\d{1,3}[a-z]?|[A-Z])[\.)]\s+/i, "").replace(/\?+$/g, "").trim();
  const questionText = `Would you ${questionVerb(item)} ${action.charAt(0).toLowerCase()}${action.slice(1)}?`;
  return {
    id: `question-${item.id}`,
    meeting_item_id: item.id,
    jurisdiction: body?.jurisdiction ?? "Unknown jurisdiction",
    question_text: summarizeText(questionText, 260),
    short_summary: summarizeText(action, 240),
    neutral_context: summarizeText(item.source_text, 700),
    fiscal_impact: item.fiscal_impact_summary,
    arguments_for: [],
    arguments_against: [],
    affected_groups: [],
    policy_area: item.policy_area,
    status: "draft",
    source_urls: [item.source_url, ...meeting.source_urls].filter((url, index, urls): url is string => Boolean(url) && urls.indexOf(url) === index),
    confidence_score: Number(Math.min(0.78, item.confidence_score).toFixed(2)),
  };
}

function buildBodies(seeds: PublicMeetingSourceSeed[]): PublicBodyRecord[] {
  const now = new Date().toISOString();
  return seeds.map((seed) => ({
    id: seedToBodyId(seed),
    name: seed.name,
    jurisdiction: seed.jurisdiction,
    level: seed.level,
    website: seed.website ?? null,
    source_url: seed.sourceUrl ?? seed.meetingIndexUrl ?? null,
    meeting_index_url: seed.meetingIndexUrl ?? null,
    scraper_type: seed.scraperType,
    active: seed.active,
    seed_source_id: seed.id,
    notes: seed.notes ?? null,
    created_at: now,
    updated_at: now,
  }));
}

function dedupeById<T extends { id: string }>(records: T[]) {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}

export async function runPublicMeetingImport(options: { sourceIds?: string[] } = {}): Promise<PublicMeetingIngestionReport> {
  await ensureOutputDirs();
  const seeds = await readJsonFile<PublicMeetingSourceSeed[]>(PUBLIC_MEETING_PATHS.seedSources, []);
  const selectedSeeds = options.sourceIds?.length ? seeds.filter((seed) => options.sourceIds!.includes(seed.id)) : seeds;
  if (options.sourceIds?.some((id) => !selectedSeeds.some((seed) => seed.id === id))) throw new Error("Unknown public meeting source ID");
  if (!options.sourceIds?.length) await importPublicMeetingOfficialRosters();
  const [previousBodies, previousMeetings, previousItems, previousVotes, previousActions, previousQuestions, previousProviders] = await Promise.all([
    readJsonFile<PublicBodyRecord[]>(PUBLIC_MEETING_PATHS.bodies, []),
    readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_PATHS.meetings, []),
    readJsonFile<PublicMeetingItemRecord[]>(PUBLIC_MEETING_PATHS.meetingItems, []),
    readJsonFile<VoteRecord[]>(PUBLIC_MEETING_PATHS.voteRecords, []),
    readJsonFile<OfficialMeetingActionRecord[]>(PUBLIC_MEETING_PATHS.officialActions, []),
    readJsonFile<CitizenVoteQuestionRecord[]>(PUBLIC_MEETING_PATHS.citizenQuestions, []),
    readJsonFile<PublicMeetingProviderReport[]>(PUBLIC_MEETING_PATHS.providerReport, []),
  ]);
  const archiveDiscovery = await collectHistoricalArchiveMeetings(selectedSeeds, previousItems);
  const checkedAt = new Date().toISOString();
  let retainedMeetings = previousMeetings;
  const school = archiveDiscovery.providerReports.find(p => p.source_id === "carson-city-school-district" && p.failures);
  if (school) {
    // Preserve the failed calendar attempt and its last successful check. Only
    // previously indexed district meetings may receive additional document URLs.
    const recovery = await recoverCarsonSchoolDocuments(previousMeetings, fetchText, new Date(checkedAt));
    retainedMeetings = recovery.meetings;
    const evidence = await readJsonFile<SchoolCalendarObservation | null>("data/seed/carson-school-calendar-observations.json", null);
    const existing = new Set(previousMeetings.flatMap(m => m.public_body_id.startsWith("body-carson-city-school-district-")
      && m.meeting_date ? [civicEventDay(m.meeting_date) ?? ""] : []));
    const seed = selectedSeeds.find(seed => seed.id === school.source_id)!;
    const notices = observedSchoolNotices(seed, evidence, existing, new Date(checkedAt));
    archiveDiscovery.drafts.push(...notices);
    if (notices.length) school.notes += ` Added ${notices.length} previously unseen dates from a separate browser observation.`;
    school.notes = [school.notes, `Public school folders added ${recovery.added} document links to ${recovery.updated} retained meetings.`,
      ...recovery.warnings].filter(Boolean).join(" ");
  }
  const parent = archiveDiscovery.providerReports.find(p => p.source_id === "carson-city-school-participation");
  if (parent && (parent.failures || parent.notes?.includes("Official school calendar:"))) {
    // Do not count reviewed dates as a successful live calendar fetch.
    const seed = selectedSeeds.find(seed => seed.id === parent.source_id)!;
    const notices = observedParentNotices(seed, previousMeetings, archiveDiscovery.drafts.filter(row => row.sourceId === seed.id),
      new Date(checkedAt), message => { parent.notes = [parent.notes, message].filter(Boolean).join(" "); });
    archiveDiscovery.drafts.push(...notices.filter(row => isMeetingDateInDiscoveryWindow(row.meetingDate)));
  }
  const discoveryStatePath = "data/generated/public-meeting-discovery-state.json";
  type DiscoveryState = { sourceId: string; lastAttemptAt: string; lastSuccessAt: string | null; failures: number; meetingsDiscovered: number; error: string | null };
  const priorState = await readJsonFile<{ records: DiscoveryState[] }>(discoveryStatePath, { records: [] });
  const discoveryStates = new Map(priorState.records.map((state) => [state.sourceId, state]));
  for (const provider of archiveDiscovery.providerReports) {
    const previous = discoveryStates.get(provider.source_id);
    discoveryStates.set(provider.source_id, {
      sourceId: provider.source_id, lastAttemptAt: checkedAt,
      lastSuccessAt: provider.failures === 0 && provider.historical_ingestion_supported ? checkedAt : previous?.lastSuccessAt ?? null,
      failures: provider.failures, meetingsDiscovered: provider.meetings_discovered,
      error: provider.failures ? provider.notes : !provider.historical_ingestion_supported ? "No dated meetings extracted; adapter or source review required." : null,
    });
  }
  await writeJsonFile(discoveryStatePath, { generatedAt: checkedAt, records: [...discoveryStates.values()] });
  const archiveBodies = dedupeById(archiveDiscovery.drafts.map((draft) => buildArchiveBody({
    id: draft.sourceId,
    name: draft.publicBodyName,
    jurisdiction: draft.jurisdiction,
    level: draft.level,
    website: null,
    sourceUrl: draft.sourceUrl,
    meetingIndexUrl: draft.sourceUrl,
    agendaArchiveUrl: draft.agendaUrl,
    minutesArchiveUrl: draft.minutesUrl,
    packetArchiveUrl: draft.packetUrl,
    videoArchiveUrl: draft.videoUrl,
    scraperType: "html",
    active: true,
    notes: null,
  }, draft.publicBodyName, new Date().toISOString())));
  const bodies = dedupeById([...previousBodies, ...buildBodies(selectedSeeds), ...archiveBodies]);
  const bodiesById = new Map(bodies.map((body) => [body.id, body]));
  const bodiesBySeedId = new Map(bodies.map((body) => [body.seed_source_id, body]));
  const manualDocuments = options.sourceIds?.length ? [] : await collectManualDocuments();
  const extractedDocuments = await Promise.all(manualDocuments.map((document) => extractDocumentText(document, bodiesById, bodiesBySeedId)));
  const meetings: PublicMeetingRecord[] = [];
  const items: PublicMeetingItemRecord[] = [];
  const votes: VoteRecord[] = [];
  const officialActions: OfficialMeetingActionRecord[] = [];
  const questions: CitizenVoteQuestionRecord[] = [];
  const errors: PublicMeetingIngestionReport["errors"] = [...archiveDiscovery.errors];

  for (const extracted of extractedDocuments) {
    if (extracted.error) errors.push({ document_id: extracted.importDocument.id, message: extracted.error });
    if (!extracted.text) continue;
    const meeting = buildMeeting(extracted);
    meetings.push(meeting);
    const meetingItems = buildItems(meeting, extracted);
    for (const item of meetingItems) {
      item.vote_outcome = item.vote_outcome ?? extractTopicOutcome(item.source_text);
      if (itemHasUnnamedVoteOutcome(item) && item.roll_call_status !== "parsed") item.roll_call_status = "needs_roll_call_review";
    }
    items.push(...meetingItems);
    votes.push(...meetingItems.flatMap(buildVotesForItem));
    officialActions.push(...meetingItems.flatMap((item) => extractOfficialActionsForItem(item, { meeting, body: extracted.body })));
    for (const item of meetingItems) {
      const question = buildCitizenQuestion(item, meeting, extracted.body);
      if (question) questions.push(question);
    }
  }

  const archiveMeetings = archiveDiscovery.drafts.map(archiveDraftToMeeting);
  const archiveMeetingById = new Map(archiveMeetings.map((meeting) => [meeting.id, meeting]));
  const archiveItems = archiveDiscovery.drafts.flatMap((draft) => {
    const meeting = archiveMeetingById.get(draft.id);
    return meeting ? buildArchiveItems(meeting, draft) : [];
  });
  items.push(...archiveItems);
  for (const item of archiveItems) {
    item.vote_outcome = item.vote_outcome ?? extractTopicOutcome(item.source_text);
    if (itemHasUnnamedVoteOutcome(item) && item.roll_call_status !== "parsed") item.roll_call_status = "needs_roll_call_review";
  }
  votes.push(...archiveItems.flatMap(buildVotesForItem));
  officialActions.push(
    ...archiveItems.flatMap((item) => {
      const meeting = archiveMeetingById.get(item.meeting_id);
      const body = meeting ? bodiesById.get(meeting.public_body_id) ?? null : null;
      return meeting ? extractOfficialActionsForItem(item, { meeting, body }) : [];
    }),
  );
  for (const item of archiveItems) {
    const meeting = archiveMeetingById.get(item.meeting_id);
    const body = meeting ? bodiesById.get(meeting.public_body_id) ?? null : null;
    if (!meeting) continue;
    const question = buildCitizenQuestion(item, meeting, body);
    if (question) questions.push(question);
  }

  const agencyHistory = reconcileNevadaAgencyMeetingHistory(retainedMeetings.map(removeMisclassifiedSchoolPortalDocuments), dedupeById([...meetings, ...archiveMeetings]));
  const dedupedMeetings = reconcilePriorityRetainedMetadataPaths(reconcileCrossProviderMeetingIdentities(agencyHistory.meetings), archiveDiscovery.drafts);
  const realMeetingIds = new Set(dedupedMeetings.map((meeting) => meeting.id));
  const canonicalMeetingIds = new Map(dedupedMeetings.flatMap((meeting) => (meeting.meeting_alias_ids ?? []).map((id) => [id, meeting.id] as const)));
  const dedupedItems = dedupeById([...previousItems, ...items].map((item) => {
    const documentOwner = /^meeting-nv-(?:cannabis|taxation)-public-meetings-/.test(item.meeting_id) && item.source_url ? agencyHistory.documentMeetingIds.get(item.source_url) : null;
    const meetingId = documentOwner ?? item.meeting_id;
    return { ...item, meeting_id: canonicalMeetingIds.get(meetingId) ?? meetingId };
  })).filter((item) => realMeetingIds.has(item.meeting_id) && item.source_method !== "manual_fixture");
  const realItemIds = new Set(dedupedItems.map((item) => item.id));
  const meetingIdByItem = new Map(dedupedItems.map((item) => [item.id, item.meeting_id]));
  const dedupedVotes = dedupeById([...previousVotes, ...votes]).filter((vote) => realItemIds.has(vote.meeting_item_id));
  const officialMatchCandidates = await loadOfficialActionMatchCandidates();
  const dedupedOfficialActions = applyOfficialActionMatches(dedupeById([...previousActions, ...officialActions].map((action) => ({ ...action, meeting_id: meetingIdByItem.get(action.topic_item_id) ?? canonicalMeetingIds.get(action.meeting_id) ?? action.meeting_id }))).filter((action) => realItemIds.has(action.topic_item_id)), {
    meetings: dedupedMeetings,
    bodies,
    candidates: officialMatchCandidates,
  });
  const dedupedMeetingVotingCards = buildMeetingVotingCards({
    meetings: dedupedMeetings,
    bodies,
    items: dedupedItems,
    officialActions: dedupedOfficialActions,
  });
  const dedupedQuestions = dedupeById([...previousQuestions, ...questions]).filter((question) => realItemIds.has(question.meeting_item_id));

  await Promise.all([
    writeJsonFile(PUBLIC_MEETING_PATHS.bodies, bodies),
    writeJsonFile(PUBLIC_MEETING_PATHS.meetings, dedupedMeetings),
    writeJsonFile(PUBLIC_MEETING_PATHS.meetingItems, dedupedItems),
    writeJsonFile(PUBLIC_MEETING_PATHS.voteRecords, dedupedVotes),
    writeJsonFile(PUBLIC_MEETING_PATHS.officialActions, dedupedOfficialActions),
    writeJsonFile(PUBLIC_MEETING_PATHS.meetingVotingCards, dedupedMeetingVotingCards),
    writeJsonFile(PUBLIC_MEETING_PATHS.citizenQuestions, dedupedQuestions),
    writeJsonFile(PUBLIC_MEETING_PATHS.providerReport, options.sourceIds?.length ? [...new Map([...previousProviders, ...archiveDiscovery.providerReports].map((provider) => [provider.source_id, provider])).values()] : archiveDiscovery.providerReports),
  ]);
  await writePublicMeetingRuntimeArtifacts({
    bodies,
    meetings: dedupedMeetings,
    votingCards: dedupedMeetingVotingCards,
    officialActions: dedupedOfficialActions,
  });
  await writePublicCivicCaseArtifacts({
    bodies,
    meetings: dedupedMeetings,
    items: dedupedItems,
    votingCards: dedupedMeetingVotingCards,
  });

  const report: PublicMeetingIngestionReport = {
    generated_at: new Date().toISOString(),
    seed_sources: seeds.length,
    public_bodies: bodies.length,
    manual_documents_found: manualDocuments.length,
    manual_documents_parsed: extractedDocuments.filter((document) => document.text).length,
    meetings: dedupedMeetings.length,
    meeting_items: dedupedItems.length,
    vote_records: dedupedVotes.length,
    official_actions: dedupedOfficialActions.length,
    meeting_voting_cards: dedupedMeetingVotingCards.length,
    citizen_vote_questions: dedupedQuestions.length,
    low_confidence_items: dedupedItems.filter((item) => item.confidence_score < 0.5).length,
    ocr_needed_documents: extractedDocuments.filter((document) => document.method === "ocr_needed").length,
    errors,
    provider_reports: archiveDiscovery.providerReports,
    output_files: PUBLIC_MEETING_OUTPUT_FILES,
  };
  await writeJsonFile(PUBLIC_MEETING_PATHS.ingestionReport, report);
  return report;
}
