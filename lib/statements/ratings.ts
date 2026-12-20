import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { parseStatementPath, statementHref, statementId, type CivicStatement } from "./subject";

export const choices = {
  supports: "Supports",
  contradicts: "Contradicts",
  mixed: "Mixed evidence",
  insufficient: "Not enough evidence",
} as const;

export type RatingChoice = keyof typeof choices;
export const choiceKeys = Object.keys(choices) as RatingChoice[];
export type RatingSummary = Record<RatingChoice, number> & { total: number };
export type RatingMember = { id: string; accountId: string; moderator: boolean };
type Subject = Pick<CivicStatement, "authorId" | "ownerIds">;
type Citation = { citation: string; reason: string };
type Evidence = Citation & { choice: RatingChoice; updated?: string }; // legacy ratings have no date
type Correction = Citation & { updated: string };
type Entry<T> = {
  member: string; revision: string; evidence: T | null; reports: string[]; hidden: boolean;
};
export type Ratings = { entries: Entry<Evidence>[]; correction?: Entry<Correction> };
export const emptyRatings = (): Ratings => ({ entries: [] });
export class RatingError extends Error {}

export function ratingKey(id: string) {
  if (!/^[0-9a-f]{64}$/.test(id)) throw new RatingError("changed");
  return "statement-ratings-" + id;
}

export async function resolveRatingTarget(
  path: FormDataEntryValue | null,
  resolve: (path: string, options: { requireOwnershipCheck: true }) => Promise<CivicStatement | null>,
) {
  const parsed = typeof path === "string" ? parseStatementPath(path) : null;
  if (!parsed || typeof path !== "string") throw new RatingError("changed");
  const current = await resolve(path, { requireOwnershipCheck: true });
  if (!current || statementHref(current) !== path) throw new RatingError("changed");
  return { statement: current, id: parsed.id };
}

export function ownsStatement(statement: Subject, actor: RatingMember | null) {
  return Boolean(actor && [statement.authorId, ...(statement.ownerIds ?? [])].some(
    id => id && (id === actor.id || id === actor.accountId),
  ));
}

// The private ledger needs a stable key for edits, without a cross-statement public identifier.
function memberKey(id: string, actor: RatingMember) {
  return createHash("sha256").update(id + ":" + actor.id).digest("hex");
}

const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const email = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const publicPage = /^\/(?:accountability|credibility|records|events|issues|voting|elections|officials|candidates|cases|debates|petitions|posts|statements|voices\/announcements)(?:\/|$)/;

// Links are displayed as untrusted citations. Never request or embed user-supplied URLs.
export function publicCitation(input: string) {
  const value = input.trim();
  if (!value || value.length > 800 || unsafeText.test(value) || /[\s\\]/.test(value) ||
      !/^(?:https:\/\/[^/]|\/[^/])/i.test(value)) return null;
  const url = URL.parse(value, "https://www.directyourdemocracy.com");
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, "");
  if (!host.includes(".") || isIP(host) || host.includes(":") ||
      /\.(?:localhost|local|lan|home|internal|invalid|test|example|arpa)$/.test(host)) return null;
  if (url.pathname === "/" && !url.search) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(url.href); } catch { return null; }
  if (unsafeText.test(decoded) || email.test(decoded) || /[\r\n\\]/.test(decoded)) return null;
  for (const key of url.searchParams.keys()) {
    if (/(?:token|password|secret|credential|api[-_]?key|signature|^sig$|session|auth|email|^code$|^key$|^next$|redirect)/i.test(key)) return null;
  }
  if (host === "directyourdemocracy.com" || host === "www.directyourdemocracy.com") {
    // Never turn a normalized absolute URL into a protocol-relative or private site link.
    if (!publicPage.test(url.pathname) || /%2f|%5c/i.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  }
  return url.href;
}

function readCitation(form: FormData): Citation {
  const source = form.get("citation");
  const citation = typeof source === "string" ? publicCitation(source) : null;
  if (!citation) throw new RatingError("citation");
  const raw = form.get("reason");
  const reason = typeof raw === "string" ? raw.normalize("NFC").trim() : "";
  if (reason.length < 12 || reason.length > 400 || unsafeText.test(reason) || email.test(reason)) {
    throw new RatingError("reason");
  }
  return { citation, reason };
}

function readEvidence(form: FormData): Evidence {
  const choice = form.get("choice");
  if (typeof choice !== "string" || !Object.hasOwn(choices, choice)) throw new RatingError("choice");
  return { choice: choice as RatingChoice, ...readCitation(form), updated: new Date().toISOString() };
}

export function ratingSummary(data: Ratings): RatingSummary {
  const summary = { supports: 0, contradicts: 0, mixed: 0, insufficient: 0, total: 0 };
  for (const row of data.entries) {
    if (row.hidden || !row.evidence) continue;
    summary[row.evidence.choice]++;
    summary.total++;
  }
  return summary;
}

// Keep the public history independent of viewer permissions, including moderators.
// Never date an older rating by the file timestamp or by a moderation decision.
export function historySnapshot(data: Ratings) {
  const summary = ratingSummary(data);
  const note = data.correction?.hidden ? null : data.correction?.evidence;
  const correction = note ? { text: note.reason, citation: note.citation, updated: note.updated } : null;
  let last = correction?.updated;
  for (const row of data.entries) {
    const updated = !row.hidden && row.evidence?.updated;
    if (updated && (!last || updated > last)) last = updated;
  }
  return { summary, correction, last, disputed: summary.supports > 0 && summary.contradicts > 0 };
}

// A linked candidate account can block self-rating but it cannot speak for
// the subject of a summary. Only the named original profile can add a note.
function originalAuthor(statement: CivicStatement, actor: RatingMember | null) {
  return Boolean(actor?.id && actor.accountId && actor.id === statement.authorId && statement.author.trim() &&
    statement.form === "original" && ["resident", "discussion", "video", "announcement"].includes(statement.kind));
}

export function ratingView(data: Ratings, id: string, statement: CivicStatement, actor: RatingMember | null) {
  const key = actor && memberKey(id, actor);
  const ownStatement = ownsStatement(statement, actor);
  const own = key ? data.entries.find(row => row.member === key) : undefined;
  const review = Boolean(actor?.moderator && !ownStatement);
  const canCorrect = originalAuthor(statement, actor);
  const note = data.correction;
  function visibleEntry<T>(row: Entry<T>) {
    if (!row.evidence || (row.hidden && !review)) return null;
    const mine = key === row.member;
    return {
      ...row.evidence, revision: row.revision, mine, hidden: row.hidden,
      reported: Boolean(key && row.reports.includes(key)),
      reportCount: review && !mine ? row.reports.length : 0,
      canModerate: review && !mine,
    };
  }
  return {
    summary: ratingSummary(data), ownStatement, canCorrect,
    correction: note ? visibleEntry(note) : null,
    correctionRevision: canCorrect && key === note?.member ? note.revision : "",
    correctionHeld: Boolean(canCorrect && note?.hidden),
    myCorrection: canCorrect && key === note?.member ? note.evidence : null,
    revision: own?.revision ?? "",
    mine: own?.evidence ?? null,
    held: Boolean(own?.hidden),
    entries: data.entries.flatMap(row => {
      const entry = visibleEntry(row);
      return entry ? [entry] : [];
    }),
  };
}

function withdraw(row: Entry<Evidence | Correction> | undefined) {
  if (!row?.evidence) throw new RatingError("stale");
  // Retain only an opaque revision and any moderation hold to prevent replay.
  row.evidence = null;
  row.reports = [];
  row.revision = randomUUID();
}

export function updateRating(data: Ratings, id: string, statement: CivicStatement, actor: RatingMember | null, form: FormData) {
  if (!actor?.id || !actor.accountId) throw new RatingError("signin");
  const key = memberKey(id, actor);
  const intent = form.get("intent");
  const revision = form.get("revision");
  if (typeof revision !== "string") throw new RatingError("stale");
  if (intent === "correct" || intent === "withdrawCorrection") {
    if (!originalAuthor(statement, actor)) throw new RatingError("restricted");
    if (id !== statementId(statement)) throw new RatingError("changed");
    const prior = data.correction;
    if ((prior && prior.member !== key) || (prior?.revision ?? "") !== revision) throw new RatingError("stale");
    if (intent === "withdrawCorrection") {
      withdraw(prior);
      return "correctionWithdrawn";
    }
    const evidence = { ...readCitation(form), updated: new Date().toISOString() };
    data.correction = { member: key, evidence, revision: randomUUID(), reports: [], hidden: prior?.hidden ?? false };
    return data.correction.hidden ? "held" : "corrected";
  }
  if (intent === "rate" || intent === "withdraw") {
    const row = data.entries.find(r => r.member === key);
    if ((row?.revision ?? "") !== revision) throw new RatingError("stale");
    if (intent === "withdraw") {
      withdraw(row);
      return "withdrawn";
    }
    if (ownsStatement(statement, actor)) throw new RatingError("self");
    const evidence = readEvidence(form);
    if (row) {
      row.evidence = evidence;
      row.revision = randomUUID();
      row.reports = [];
    } else {
      data.entries.unshift({ member: key, revision: randomUUID(), evidence, reports: [], hidden: false });
    }
    return row?.hidden ? "held" : "saved";
  }

  const target = data.correction?.revision === revision ? data.correction : data.entries.find(r => r.revision === revision);
  if (!target?.evidence) throw new RatingError("stale");
  if (target.member === key) throw new RatingError("self");
  if (intent === "report" && !target.hidden) {
    if (!target.reports.includes(key)) target.reports.push(key);
    return "reported";
  }
  if (!actor.moderator || ownsStatement(statement, actor)) throw new RatingError("restricted");
  if (intent === "hide" && !target.hidden) target.hidden = true;
  else if (intent === "restore" && target.hidden) target.hidden = false;
  else if (intent !== "dismiss" || !target.reports.length || target.hidden) throw new RatingError("stale");
  target.revision = randomUUID();
  target.reports = [];
  return "moderated";
}
