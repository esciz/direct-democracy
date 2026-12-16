import type { PublicMeetingRecord } from "@/lib/public-meetings/types";

const DAY = 86_400_000;

function collapseDeclaredMeetingAliases(meetings: PublicMeetingRecord[]) {
  meetings = repairNativeProviderAliasClaims(meetings);
  const byId = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const claims = new Map<string, Set<string>>();
  for (const meeting of meetings) for (const alias of meeting.meeting_alias_ids ?? []) {
    if (alias === meeting.id) continue;
    const owners = claims.get(alias) ?? new Set<string>();
    owners.add(meeting.id); claims.set(alias, owners);
  }
  const canonicalId = (id: string) => {
    const seen = new Set<string>();
    let current = id;
    while (claims.has(current)) {
      const owners = claims.get(current)!;
      // Conflicting or cyclic assertions require review, never an arbitrary winner.
      if (owners.size !== 1 || seen.has(current)) return id;
      seen.add(current);
      current = [...owners][0];
    }
    return current;
  };
  const groups = new Map<string, PublicMeetingRecord[]>();
  for (const meeting of meetings) {
    const id = canonicalId(meeting.id);
    groups.set(id, [...(groups.get(id) ?? []), meeting]);
  }
  return [...groups].map(([id, group]) => {
    const canonical = byId.get(id)!;
    if (group.length === 1) return canonical;
    const merged = { ...canonical };
    for (const field of ["agenda_url", "minutes_url", "packet_url", "video_url", "transcript_url"] as const) {
      merged[field] = canonical[field] ?? group.find((meeting) => meeting[field])?.[field] ?? null;
    }
    // An alias contributes evidence, never its stale date, title, or governing body.
    merged.meeting_alias_ids = [...new Set(group.flatMap((meeting) => [meeting.id, ...(meeting.meeting_alias_ids ?? [])]))].filter((alias) => alias !== id);
    merged.source_identity_evidence = [...new Set(group.flatMap((meeting) => meeting.source_identity_evidence ?? []))];
    merged.source_urls = [...new Set(group.flatMap((meeting) => [...meeting.source_urls, meeting.agenda_url, meeting.minutes_url, meeting.packet_url, meeting.video_url, meeting.transcript_url].filter((url): url is string => Boolean(url))))];
    merged.source_local_paths = [...new Set(group.flatMap((meeting) => meeting.source_local_paths ?? []))];
    merged.document_hashes = [...new Set(group.flatMap((meeting) => meeting.document_hashes))];
    merged.key_actions = [...new Set(group.flatMap((meeting) => meeting.key_actions))];
    merged.vote_results = [...new Map(group.flatMap((meeting) => meeting.vote_results).map((vote) => [JSON.stringify(vote), vote])).values()];
    merged.source_document_count = Math.max(...group.map((meeting) => meeting.source_document_count), merged.source_urls.length);
    merged.created_at = group.map((meeting) => meeting.created_at).sort()[0];
    merged.updated_at = group.map((meeting) => meeting.updated_at).sort().at(-1)!;
    return merged;
  });
}

/** Repair the historical URL-union bug, without weakening ambiguous-alias validation.
 * Two native provider IDs identify distinct postings. Only the explicit school
 * amendment proof produced by our evidence reconciler can supersede one posting.
 * Keep all documents, records, and retracted claims available for review.
 */
export function repairNativeProviderAliasClaims(meetings: PublicMeetingRecord[]) {
  const native = (id: string) => id.match(/^meeting-(.+)-(primegov|diligent)-(\d+)$/);
  return meetings.map((meeting) => {
    const own = native(meeting.id);
    if (!own) return meeting;
    const retracted: string[] = [];
    const aliases = (meeting.meeting_alias_ids ?? []).filter((alias) => {
      const other = native(alias);
      if (!other || own[1] !== other[1] || own[2] !== other[2] || alias === meeting.id) return true;
      const explicitAmendment = own[2] === "diligent" && /^(?:clark|washoe)-county-school-district$/.test(own[1])
        && /\bamended\b/i.test(meeting.title)
        && meeting.source_identity_evidence?.some((proof) => proof.startsWith(`The official school Diligent portal explicitly labels ${meeting.id} AMENDED. Its original posting ${alias} has the same provider, governing body, exact published start `));
      if (explicitAmendment) return true;
      retracted.push(alias);
      return false;
    });
    if (!retracted.length) return meeting;
    return { ...meeting, meeting_alias_ids: aliases, source_identity_evidence: [...new Set([
      ...(meeting.source_identity_evidence ?? []),
      ...retracted.map((alias) => `Retracted URL-union alias claim ${alias} -> ${meeting.id}: distinct native ${own[2]} meeting IDs are not identity evidence; retained source documents are unchanged.`),
    ])] };
  });
}

/** Refreshes are observations, never deletion instructions. Missing rows retain their evidence. */
export function mergeMeetingHistory(previous: PublicMeetingRecord[], incoming: PublicMeetingRecord[]) {
  const records = new Map(previous.filter((meeting) => meeting.source_method !== "manual_fixture").map((meeting) => [meeting.id, meeting]));
  for (const meeting of incoming.filter((row) => row.source_method !== "manual_fixture")) {
    // Cross-ID merges run after every observation so all retained and incoming
    // ownership claims are available to the conflict/cycle check together.
    const old = records.get(meeting.id);
    if (!old) { records.set(meeting.id, meeting); continue; }
    const merged = { ...old, ...meeting, created_at: old.created_at };
    for (const field of ["agenda_url", "minutes_url", "packet_url", "video_url", "transcript_url", "meeting_summary", "meeting_date", "meeting_type"] as const) {
      merged[field] = meeting[field]?.trim() ? meeting[field] : old[field];
    }
    merged.meeting_alias_ids = [...new Set([...(old.meeting_alias_ids ?? []), ...(meeting.meeting_alias_ids ?? [])])].filter((id) => id !== meeting.id);
    merged.source_identity_evidence = [...new Set([...(old.source_identity_evidence ?? []), ...(meeting.source_identity_evidence ?? [])])];
    merged.meeting_status = meeting.meeting_status ?? old.meeting_status;
    merged.meeting_category = meeting.meeting_category ?? old.meeting_category;
    merged.meeting_time_known = meeting.meeting_time_known ?? old.meeting_time_known;
    merged.location = meeting.location?.trim() ? meeting.location : old.location;
    merged.source_urls = [...new Set([...old.source_urls, ...meeting.source_urls])];
    merged.document_hashes = [...new Set([...old.document_hashes, ...meeting.document_hashes])];
    merged.source_local_paths = [...new Set([...(old.source_local_paths ?? []), ...(meeting.source_local_paths ?? [])])];
    merged.source_document_count = Math.max(old.source_document_count, meeting.source_document_count, merged.source_urls.length);
    if (!meeting.vote_results.length) merged.vote_results = old.vote_results;
    if (!meeting.key_actions.length) merged.key_actions = old.key_actions;
    // An unchanged observation must not present historical evidence as freshly updated.
    const comparable = (row: PublicMeetingRecord) => JSON.stringify(Object.fromEntries(Object.entries({ ...row, updated_at: undefined, source_local_paths: row.source_local_paths ?? [], meeting_alias_ids: row.meeting_alias_ids ?? [], source_identity_evidence: row.source_identity_evidence ?? [] }).sort(([left], [right]) => left.localeCompare(right))));
    if (comparable(merged) === comparable(old)) merged.updated_at = old.updated_at;
    records.set(meeting.id, merged);
  }
  // Scoped refreshes may observe an old alias while its canonical source is not
  // selected. Reapply retained identity evidence so those rows cannot reappear.
  return collapseDeclaredMeetingAliases([...records.values()]);
}

export function meetingLifecycle(meeting: Pick<PublicMeetingRecord, "meeting_date" | "title" | "minutes_url"> & { meeting_status?: string; meeting_category?: string }, now = new Date(), minutesExtracted = false) {
  const timestamp = Date.parse(meeting.meeting_date ?? "");
  const dateKnown = Number.isFinite(timestamp);
  const cancelled = meeting.meeting_status === "cancelled" || meeting.meeting_status !== "rescheduled" && /\b(cancelled|canceled|cancellation)\b/i.test(meeting.title.replace(/_/g, " "));
  const postponed = meeting.meeting_status !== "rescheduled" && /\bpostponed\b/i.test(meeting.title.replace(/_/g, " "));
  // Keep the full meeting day active when official end times are not available.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const meetingDay = /^\d{4}-\d{2}-\d{2}$/.test(meeting.meeting_date ?? "") ? meeting.meeting_date : dateKnown ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(timestamp)) : null;
  const phase = !dateKnown ? "date_unconfirmed" : cancelled || postponed || meetingDay! < today ? "archived" : "upcoming";
  const daysSinceMeeting = dateKnown ? Math.max(0, Math.floor((now.getTime() - timestamp) / DAY)) : null;
  const minutesExpected = meeting.meeting_category !== "parent_organization" && !postponed;
  const minutesStatus = cancelled ? "cancelled" : minutesExtracted ? "extracted" : meeting.minutes_url ? "published" : phase === "archived" && minutesExpected ? "awaiting_publication" : "not_due";
  const minutesOverdue = minutesStatus === "awaiting_publication" && (daysSinceMeeting ?? 0) >= 30;
  const nextAction = cancelled ? "none" : postponed ? "verify_rescheduled_date" : phase === "date_unconfirmed" ? "verify_meeting_date" : minutesStatus === "published" ? "retrieve_and_extract_minutes" : minutesStatus === "awaiting_publication" ? "check_official_minutes_archive" : phase === "upcoming" ? "refresh_calendar_and_agenda" : "periodic_archive_check";
  const checkCadenceHours = phase === "upcoming" ? 24 : minutesStatus === "awaiting_publication" ? (daysSinceMeeting! <= 45 ? 24 : daysSinceMeeting! <= 180 ? 168 : 720) : 720;
  return { phase, minutesStatus, minutesOverdue, daysSinceMeeting, nextAction, checkCadenceHours } as const;
}

export type DocumentRefreshState = {
  documentId: string;
  sourceId?: string;
  lastAttemptAt: string;
  lastSuccessAt: string | null;
  nextAttemptAt: string;
  consecutiveFailures: number;
  status: string;
  failureReason?: string | null;
  retryHost?: string;
  retryAfter?: string;
};

export function documentRefreshIntervalMs(documentType: string, meetingDate: string | null, now: Date) {
  const date = Date.parse(meetingDate ?? "");
  const ageDays = Number.isFinite(date) ? (now.getTime() - date) / DAY : Infinity;
  if (ageDays < -14) return 7 * DAY;
  if (ageDays < 2) return DAY;
  if (/minutes|result|vote|transcript/.test(documentType) && ageDays <= 90) return 7 * DAY;
  return 30 * DAY;
}

export function recordDocumentAttempt(input: { documentId: string; sourceId?: string; status: string; failureReason?: string | null; documentType: string; meetingDate: string | null; previous?: DocumentRefreshState; now: Date }): DocumentRefreshState {
  const succeeded = ["downloaded", "newly_cached", "cached", "unchanged", "updated_content"].includes(input.status);
  const failures = succeeded ? 0 : (input.previous?.consecutiveFailures ?? 0) + 1;
  const daysUntilMeeting = (Date.parse(input.meetingDate ?? "") - input.now.getTime()) / DAY;
  const nearMeeting = daysUntilMeeting >= -2 && daysUntilMeeting <= 14;
  const delay = succeeded ? documentRefreshIntervalMs(input.documentType, input.meetingDate, input.now)
    : input.status === "security_rejected" ? 30 * DAY
    : input.status === "unavailable" ? (nearMeeting ? DAY : 7 * DAY)
    : Math.min(nearMeeting ? DAY : 7 * DAY, 6 * 3_600_000 * 2 ** Math.min(failures - 1, 6));
  return { documentId: input.documentId, sourceId: input.sourceId ?? input.previous?.sourceId, status: input.status, failureReason: succeeded ? null : input.failureReason ?? null, lastAttemptAt: input.now.toISOString(), lastSuccessAt: succeeded ? input.now.toISOString() : input.previous?.lastSuccessAt ?? null, consecutiveFailures: failures, nextAttemptAt: new Date(input.now.getTime() + delay).toISOString() };
}

export function documentRefreshDue(input: { state?: DocumentRefreshState; lastSuccessfulRetrievalAt?: string | null; documentType: string; meetingDate: string | null; now: Date; force?: boolean }) {
  if (input.force) return true;
  const next = Date.parse(input.state?.nextAttemptAt ?? "");
  if (Number.isFinite(next)) return next <= input.now.getTime();
  const last = Date.parse(input.lastSuccessfulRetrievalAt ?? "");
  return !Number.isFinite(last) || last + documentRefreshIntervalMs(input.documentType, input.meetingDate, input.now) <= input.now.getTime();
}

/** Protect the next meeting and recent decisions from the historical attachment backlog.
 * Rotate sources within each tier and reserve every fifth slot for the oldest due work. */
export function selectDocumentRefreshBatch<T extends { id: string; organizationId: string | null; sourceHost: string | null; documentType: string; meetingId: string; priorityBody: boolean }>(documents: T[], state: Map<string, DocumentRefreshState>, meetingDates: Map<string, string | null>, limit: number, now = new Date()) {
  const ranks = new Map(documents.map(document => {
    const days = (Date.parse(meetingDates.get(document.meetingId) ?? "") - now.getTime()) / DAY;
    const agenda = /^(agenda|packet)$/.test(document.documentType);
    const outcome = /minutes|result|vote|transcript/.test(document.documentType);
    const rank = agenda && days >= -2 && days <= 14 ? 0
      : outcome && days >= -90 && days <= 1 ? 1
      : (agenda || outcome) && days >= -90 && days <= 60 ? 2
      : agenda || outcome ? 3 : 4;
    return [document.id, rank] as const;
  }));
  const sorted = [...documents].sort((left, right) => {
    const leftAttempt = Date.parse(state.get(left.id)?.lastAttemptAt ?? "") || 0;
    const rightAttempt = Date.parse(state.get(right.id)?.lastAttemptAt ?? "") || 0;
    return leftAttempt - rightAttempt
      || ranks.get(left.id)! - ranks.get(right.id)!
      || Number(right.documentType === "agenda") - Number(left.documentType === "agenda")
      || Number(/minutes|result|vote/.test(right.documentType)) - Number(/minutes|result|vote/.test(left.documentType))
      || (ranks.get(left.id) === 0 ? -1 : 1) * ((Date.parse(meetingDates.get(right.meetingId) ?? "") || 0) - (Date.parse(meetingDates.get(left.meetingId) ?? "") || 0))
      || Number(right.priorityBody) - Number(left.priorityBody)
      || left.id.localeCompare(right.id);
  });
  const sourceLastAttempt = new Map<string, number>();
  for (const row of state.values()) if (row.sourceId) sourceLastAttempt.set(row.sourceId, Math.max(sourceLastAttempt.get(row.sourceId) ?? 0, Date.parse(row.lastAttemptAt) || 0));
  function* rotate(rows: T[]) {
    const groups = new Map<string, T[]>();
    for (const document of rows) {
      const key = document.organizationId ?? document.sourceHost ?? document.id;
      const group = groups.get(key) ?? [];
      group.push(document);
      groups.set(key, group);
    }
    const fair = new Map([...groups].sort(([left], [right]) => (sourceLastAttempt.get(left) ?? 0) - (sourceLastAttempt.get(right) ?? 0)));
    for (let i = 0; fair.size; i++) {
      for (const [key, group] of fair) {
        yield group[i];
        if (i + 1 === group.length) fair.delete(key);
      }
    }
  }
  const selected = new Map<string, T>();
  const backlog = rotate(sorted);
  function* prioritized() {
    for (let rank = 0; rank <= 4; rank++) yield* rotate(sorted.filter(document => ranks.get(document.id) === rank));
  }
  for (const document of prioritized()) {
    if (selected.size >= limit) break;
    if (selected.has(document.id)) continue;
    if (selected.size % 5 === 4) {
      let next = backlog.next();
      while (!next.done && selected.has(next.value.id)) next = backlog.next();
      if (!next.done) selected.set(next.value.id, next.value);
    }
    if (selected.size < limit) selected.set(document.id, document);
  }
  return [...selected.values()];
}
