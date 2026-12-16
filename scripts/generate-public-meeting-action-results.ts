import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

import { normalizeTextLines, normalizeWhitespace, slugify, summarizeText } from "@/lib/public-meetings/shared";
import { cachedTopicNeedsEvidenceReview, extractRecordedOutcome } from "@/lib/public-meetings/evidence-review";
import { resolveCachedMeetingDocumentUrl } from "@/lib/public-meetings/importer";
import { isMeetingMinutesSource, meetingTextConflict } from "@/lib/public-meetings/meeting-text-evidence";
import type { PublicBodyRecord, PublicMeetingItemRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const OUTPUT_PATH = path.join(GENERATED_DIR, "public-meeting-action-results.json");
const AUDIT_PATH = path.join(GENERATED_DIR, "public-meeting-action-results-audit.json");
const MAX_MEETING_CONTEXT_CHARS = 80_000;

type ActionResultRecord = {
  id: string;
  meetingId: string;
  meetingItemId: string;
  bodyId: string | null;
  organizationId: string | null;
  actionTitle: string;
  agendaItemId: string | null;
  motionText: string | null;
  mover: string | null;
  seconder: string | null;
  outcome: string | null;
  voteCount: { yes: number; no: number; abstain: number | null } | null;
  namedVotes: Array<{ personName: string; vote: "yes" | "no" | "abstain" | "absent"; sourceSnippet: string }>;
  unanimous: boolean;
  sourceSnippet: string;
  sourceUrl: string | null;
  sourcePath: string | null;
  confidence: number;
  needsReview: boolean;
  reviewReason: string | null;
};

type DocumentTextRecord = {
  documentId: string;
  meetingId: string;
  documentType: string;
  extractedTextPath: string | null;
  extractionMethod: "native_text" | "ocr_text" | "mixed" | "failed";
  extractionQuality: "high" | "medium" | "low" | "insufficient";
  textLength: number;
  sourceUrl?: string | null;
  sourceContentHash?: string | null;
  extractedTextSha256?: string;
};

type MeetingContext = { text: string; sourceUrl: string; sourcePath: string };

function readJson<T>(fileName: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path.join(GENERATED_DIR, fileName), "utf8")) as T;
  } catch {
    return fallback;
  }
}

function cleanName(value: string) {
  return normalizeWhitespace(
    value
      .replace(/^.*\bmeeting\.\s*/i, "")
      .replace(/\b(?:mayor|councilmember|council member|commissioner|trustee|senator|assemblymember|chair|vice chair|regent|member)\b\.?/gi, "")
      .replace(/\([^)]*\)/g, "")
      .replace(/^[^A-Za-z]+|[^A-Za-z'. -]+$/g, ""),
  );
}

function isPersonLikeName(value: string) {
  return /^[A-Z][A-Za-z'. -]{2,90}$/.test(value) && !/\b(?:agenda|minutes|meeting|motion|public|comment|download|reader|windows|privacy|policy|department|services|employment)\b/i.test(value);
}

function parseVoteCount(text: string) {
  if (isAdministrativeAvailabilityNotice(text)) return null;
  const match = text.match(
    /\b(?:result\s*:\s*)?(?:approved|adopted|passed|carried|failed|denied|rejected|vote(?:\s+of)?|ayes?|nays?)[^.;\n]{0,80}?\b(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\b/i,
  );
  if (!match) return null;
  return { yes: Number(match[1]), no: Number(match[2]), abstain: match[3] ? Number(match[3]) : 0 };
}

function namedVotes(text: string): ActionResultRecord["namedVotes"] {
  const votes: ActionResultRecord["namedVotes"] = [];
  const groupPattern =
    /\b(ayes?|yeas?|nays?|noes?|abstain(?:ed|ing)?|absent|excused)\s*(?:vote|votes)?\s*[:\-]\s*([^.;\n]{2,360}?)(?=\b(?:ayes?|yeas?|nays?|noes?|abstain(?:ed|ing)?|abstentions?|absent|excused)\b\s*(?:vote|votes)?\s*[:\-]?|[.;\n]|$)/gi;
  for (const match of text.matchAll(groupPattern)) {
    const rawVote = match[1].toLowerCase();
    const vote = /nay|noe/.test(rawVote) ? "no" : /abstain/.test(rawVote) ? "abstain" : /absent|excused/.test(rawVote) ? "absent" : "yes";
    if (/^\s*(?:none|n\/a|not applicable)\b/i.test(match[2])) continue;
    for (const rawName of match[2].split(/,|;|\band\b/i)) {
      const personName = cleanName(rawName);
      if (!/^[A-Z][A-Za-z'. -]{2,80}$/.test(personName)) continue;
      votes.push({ personName, vote, sourceSnippet: normalizeWhitespace(match[0]) });
    }
  }
  const inlinePattern = /\b([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,3})\s*[:,]\s*(yes|aye|yea|no|nay|abstain|abstained|absent|excused)\b/gi;
  for (const match of text.matchAll(inlinePattern)) {
    const personName = cleanName(match[1]);
    const rawVote = match[2].toLowerCase();
    const vote = /no|nay/.test(rawVote) ? "no" : /abstain/.test(rawVote) ? "abstain" : /absent|excused/.test(rawVote) ? "absent" : "yes";
    if (/^[A-Z][A-Za-z'. -]{2,80}$/.test(personName)) votes.push({ personName, vote, sourceSnippet: normalizeWhitespace(match[0]) });
  }
  return [...new Map(votes.map((vote) => [`${vote.personName}:${vote.vote}:${vote.sourceSnippet}`, vote])).values()];
}

function extractMotion(text: string) {
  const motion =
    text.match(/\b((?:motion\s+(?:made\s+)?by|moved\s+by|upon\s+motion\s+by)\s+[^.;\n]{2,180})/i)?.[1] ??
    text.match(/\b([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,3}\s+made\s+a\s+motion\s+to\s+[^.;\n]{2,180})/i)?.[1] ??
    null;
  return motion ? summarizeText(motion, 220) : null;
}

function extractMover(text: string) {
  const match =
    text.match(/\b(?:motion\s+(?:made\s+)?by|moved\s+by|upon\s+motion\s+by)\s+([^.;,\n]{2,120})/i) ??
    text.match(/\b([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,3})\s+made\s+a\s+motion\s+to\b/i);
  if (!match) return null;
  const name = cleanName(match[1]);
  return isPersonLikeName(name) ? name : null;
}

function extractSeconder(text: string) {
  const match =
    text.match(/\bsecond(?:ed)?\s+by\s+([^.;,\n]{2,120})/i) ??
    text.match(/\b([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,3})\s+second(?:ed)?\b/i);
  if (!match) return null;
  const name = cleanName(match[1]);
  return isPersonLikeName(name) ? name : null;
}

function isAdministrativeAvailabilityNotice(text: string) {
  return (
    /\bapproved\s+minutes\s+(?:of\s+the\s+)?(?:board|commission|committee|council|meeting)[^.;\n]{0,140}\b(?:available|posted)\s+(?:on|at)\s+https?:\/\//i.test(text) ||
    /\bapproved\s+minutes\s+(?:are\s+)?(?:available|posted)\s+(?:on|at)\s+https?:\/\//i.test(text) ||
    /\bapproved\s+(?:on\s+)?this\s+\d{1,2}[^.;\n]{0,40}\s+day\s+of\b/i.test(text) ||
    /\bapproved\s+by\s+this\s+(?:board|commission|committee|council)\s+in\s+\d{4}\b/i.test(text) ||
    /\bapproved\s+[—-]\s+unanimously\s+(?:mr|mrs|ms|dr)\b/i.test(text) ||
    /\bpolling:\s+supports\b/i.test(text) ||
    /\btotal\s+yes\s+\d+%\b/i.test(text) ||
    /\bplease\s+fill\s+out\s+a\s+public\s+comment\s+interest\s+card\b/i.test(text) ||
    /\bwelcome\s+to\s+[^.]{0,80}\bagenda\s+online\b/i.test(text) ||
    /\bfree\s+viewers\s+are\s+required\b/i.test(text) ||
    /\/kids-vote\b/i.test(text) ||
    /board\.nsf\/bd-getmeetingslistforseo/i.test(text) ||
    /board\.nsf\/public/i.test(text) ||
    /onbaseagendaonline/i.test(text)
  );
}

function meetingContextByMeetingId(meetings: PublicMeetingRecord[]) {
  const records = readJson<{ records?: DocumentTextRecord[] }>("public-meeting-document-text.json", { records: [] }).records ?? [];
  const documents = readJson<{ records: Array<{ id: string; meetingId: string; documentType: string; sourceUrl: string | null; provenance?: Array<{ meetingId: string }> }> }>("public-meeting-source-documents.json", { records: [] }).records;
  const cache = readJson<{ records: Array<{ documentId: string; contentHash: string; stableLocalPath: string }> }>("public-meeting-document-cache-index.json", { records: [] }).records;
  const cacheById = new Map(cache.map(record => [record.documentId, record]));
  const held = new Set(readJson<{ pendingReview: Array<{ sourceUrl: string }> }>("public-meeting-document-association-review-candidates.json", { pendingReview: [] }).pendingReview.map(row => row.sourceUrl));
  const meetingById = new Map(meetings.flatMap(meeting => [meeting.id, ...(meeting.meeting_alias_ids ?? [])].map(id => [id, meeting] as const)));
  const byMeeting = new Map<string, MeetingContext[]>();
  for (const record of records) {
    // Shared context can upgrade a neighboring legacy item. Require native,
    // substantial minutes with an exact hash-backed citation before sharing it.
    // OCR and held text remain in the extraction ledger for explicit review.
    if (!record.extractedTextPath || record.extractionMethod !== "native_text" || !["high", "medium"].includes(record.extractionQuality)) continue;
    if (record.documentType !== "minutes" || !record.sourceContentHash) continue;
    const meeting = meetingById.get(record.meetingId);
    const cached = cacheById.get(record.documentId);
    if (!meeting || cached && cached.contentHash !== record.sourceContentHash) continue;
    const sourceUrl = resolveCachedMeetingDocumentUrl({ meeting, documentId: record.documentId, documentType: record.documentType,
      sourceHash: record.sourceContentHash, sourceUrl: record.sourceUrl ?? null, documents, cache });
    if (!sourceUrl || held.has(sourceUrl) || (record.sourceUrl && held.has(record.sourceUrl))
      || !isMeetingMinutesSource({ source_url: sourceUrl, source_document_type: "minutes" }, meeting)) continue;
    let text = "";
    try {
      text = readFileSync(path.join(process.cwd(), record.extractedTextPath), "utf8");
    } catch {
      continue;
    }
    if (text.replace(/\n$/, "").length !== record.textLength || /%PDF-\d\.\d|\u0000/.test(text)) continue;
    if (record.extractedTextSha256 && createHash("sha256").update(text).digest("hex") !== record.extractedTextSha256) continue;
    if (meetingTextConflict(text, meeting.meeting_date, "minutes")) continue;
    text = cleanTextForContext(text);
    if (text.length < 1200) continue;
    const current = byMeeting.get(meeting.id) ?? [];
    current.push({ text, sourceUrl, sourcePath: cached?.stableLocalPath ?? record.extractedTextPath });
    byMeeting.set(meeting.id, current);
  }
  return byMeeting;
}

function cleanTextForContext(value: string) {
  return normalizeTextLines(value.replace(/\f/g, "\n")).slice(0, MAX_MEETING_CONTEXT_CHARS);
}

function itemContextWindow(item: PublicMeetingItemRecord, meetingContext: string) {
  if (!meetingContext || item.vote_outcome) return "";
  // A bare item number also matches dates, amounts and references to other
  // business. Require a unique source phrase and never borrow an earlier vote.
  const candidates = [item.source_text, item.source_snippet, item.title, item.description]
    .map(value => normalizeWhitespace(value).slice(0, 140).toLowerCase())
    .filter(value => value.length >= 20 && !/\bmeeting materials\b/i.test(value));
  const folded = meetingContext.toLowerCase();
  for (const candidate of candidates) {
    const start = folded.indexOf(candidate);
    if (start < 0 || folded.indexOf(candidate, start + 1) >= 0) continue;
    const before = folded.slice(folded.lastIndexOf("\n", start) + 1, start).trim();
    if (before && !/^(?:(?:agenda )?item )?(?:\d{1,3}(?:\.[a-z\d]{1,3})*|[ivx]{1,6}|[a-z])[.)]?$/.test(before)) continue;
    const section = meetingContext.slice(start, start + 2600)
      .split(/\n+(?:(?:(?:agenda )?item\s+)?(?:\d{1,3}(?:\.[a-z\d]{1,3})*[.)]?|[ivx]{1,6}[.)]|[a-z][.)])(?:\s|$)|(?:public comments?|adjournment|consent agenda|new business|old business)\b)/i)[0];
    const window = normalizeWhitespace(section);
    if (/\b(?:(?:motion\s+(?:carried|failed|passed)|approved unanimously|adopted unanimously|vote of \d+)\b|ayes?:|nays?:)/i.test(window)) return window;
  }
  return "";
}

function generateActionResults() {
  const generatedAt = new Date().toISOString();
  const items = readJson<PublicMeetingItemRecord[]>("public-meeting-items.json", []);
  const meetings = readJson<PublicMeetingRecord[]>("public-meetings.json", []);
  const bodies = readJson<PublicBodyRecord[]>("public-meeting-bodies.json", []);
  const meetingContext = meetingContextByMeetingId(meetings);
  const meetingById = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const bodyById = new Map(bodies.map((body) => [body.id, body]));
  const records: ActionResultRecord[] = [];

  for (const record of items) {
    if (cachedTopicNeedsEvidenceReview(record)) continue;
    const meeting = meetingById.get(record.meeting_id);
    const directMinutes = isMeetingMinutesSource(record, meeting)
      && !meetingTextConflict(record.source_text, meeting?.meeting_date ?? null, "minutes");
    // Agenda language is a search key only. A matched minutes section
    // supplies its own evidence and goes to review without an inferred result
    // from the original record.
    const item = directMinutes ? record : { ...record, vote_outcome: null };
    const body = meeting ? bodyById.get(meeting.public_body_id) ?? null : null;
    const baseText = directMinutes ? normalizeWhitespace(item.source_text) : "";
    const context = (meetingContext.get(item.meeting_id) ?? []).map(source => ({ ...source,
      text: itemContextWindow(item, source.text),
    })).find(source => source.text);
    if (!directMinutes && !context) continue;
    const text = context?.text ?? baseText;
    if (["public_comment", "closed_session", "presentation"].includes(item.item_type) || isAdministrativeAvailabilityNotice(text)) continue;
    const outcome = extractRecordedOutcome(text);
    if (!outcome) continue;
    const voteCount = parseVoteCount(outcome);
    const parsedNamedVotes = namedVotes(text);
    const motionText = extractMotion(text);
    const mover = extractMover(text);
    const seconder = extractSeconder(text);
    const unanimous = /\bunanim(?:ous|ously)\b/i.test(outcome);
    const confidence = Number(
      Math.min(
        0.94,
        0.55 +
          0.14 +
          (item.vote_outcome?.toLowerCase().includes(outcome.toLowerCase()) ? 0.1 : 0) +
          (motionText ? 0.1 : 0) +
          (voteCount ? 0.08 : 0) +
          (parsedNamedVotes.length ? 0.1 : 0) +
          (unanimous ? 0.07 : 0) +
          (item.source_url || item.source_local_path ? 0.04 : 0),
      ).toFixed(2),
    );
    const reviewReason = context ? "minutes_context_requires_review"
      : item.parser_status !== "parsed" ? "minutes_item_not_fully_parsed"
      : confidence < 0.78 ? "action_result_requires_review_or_more_source_detail" : null;
    records.push({
      id: `action-result-${slugify(item.id)}`,
      meetingId: item.meeting_id,
      meetingItemId: item.id,
      bodyId: meeting?.public_body_id ?? null,
      organizationId: body?.seed_source_id ?? null,
      actionTitle: item.title,
      agendaItemId: item.item_number,
      motionText,
      mover,
      seconder,
      outcome,
      voteCount,
      namedVotes: parsedNamedVotes,
      unanimous,
      sourceSnippet: summarizeText(text, 700),
      sourceUrl: context?.sourceUrl ?? item.source_url,
      sourcePath: context?.sourcePath ?? item.source_local_path ?? item.cached_text_path ?? null,
      confidence,
      needsReview: Boolean(reviewReason),
      reviewReason,
    });
  }

  const audit = {
    generatedAt,
    totals: {
      meetingItemsScanned: items.length,
      actionResultsExtracted: records.length,
      withMotion: records.filter((record) => record.motionText).length,
      withMover: records.filter((record) => record.mover).length,
      withSeconder: records.filter((record) => record.seconder).length,
      withOutcome: records.filter((record) => record.outcome).length,
      withVoteCount: records.filter((record) => record.voteCount).length,
      withNamedVotes: records.filter((record) => record.namedVotes.length).length,
      unanimousActions: records.filter((record) => record.unanimous).length,
      needsReview: records.filter((record) => record.needsReview).length,
      unlinkedToAgendaItem: records.filter((record) => !record.agendaItemId).length,
    },
    organizationReports: Array.from(
      records.reduce((map, record) => {
        const key = record.organizationId ?? record.bodyId ?? "unknown";
        const current = map.get(key) ?? { organizationId: key, actionResults: 0, withOutcome: 0, withVoteCount: 0, withNamedVotes: 0, needsReview: 0, unlinkedToAgendaItem: 0 };
        current.actionResults += 1;
        if (record.outcome) current.withOutcome += 1;
        if (record.voteCount) current.withVoteCount += 1;
        if (record.namedVotes.length) current.withNamedVotes += 1;
        if (record.needsReview) current.needsReview += 1;
        if (!record.agendaItemId) current.unlinkedToAgendaItem += 1;
        map.set(key, current);
        return map;
      }, new Map<string, any>()).values(),
    ).sort((left, right) => right.actionResults - left.actionResults),
  };
  return { generatedAt, records, audit };
}

mkdirSync(GENERATED_DIR, { recursive: true });
const { generatedAt, records, audit } = generateActionResults();
writeFileSync(OUTPUT_PATH, `${JSON.stringify({ generatedAt, records }, null, 2)}\n`);
writeFileSync(AUDIT_PATH, `${JSON.stringify(audit, null, 2)}\n`);
console.log(`Generated ${records.length} public meeting action results at ${OUTPUT_PATH}`);
console.log(JSON.stringify(audit.totals, null, 2));
