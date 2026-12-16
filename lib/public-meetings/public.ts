import { routineReportingExclusion } from "@/lib/public-meetings/reporting-policy";
import "server-only";
import { calendarBody, calendarMeetings } from "./carson-calendar-labels";
import { publicNamedVotes } from "./public-votes";
import { describeMeetingItem } from "./meeting-brief";
import { withListingEvidence } from "@/lib/events/carson-listings";
import { getEventLifecycleStatus } from "@/lib/events/lifecycle";
import { prioritizePublicMeetingTopics } from "@/lib/public-meetings/public-record-eligibility";
import { publicItemDocument } from "@/lib/public-meetings/document-links";

import { existsSync } from "node:fs";
import { civicJsonPath, readCivicJson } from "@/lib/dataops/packed-runtime";
import { installedPublicArtifactPath } from "@/lib/dataops/installed-release";

import { PUBLIC_MEETING_PATHS, absolutePublicMeetingPath, namesMatch, normalizeName } from "@/lib/public-meetings/shared";
import { getPublicCivicCasesForCommunity } from "@/lib/public-cases/public-civic-cases";
import type {
  CitizenVoteQuestionRecord,
  CommunityMeetingSummary,
  MeetingVotingCardRecord,
  MeetingPolicyArea,
  OfficialMeetingActionRecord,
  OfficialMeetingPolicySummary,
  OfficialMeetingRecordSummary,
  OfficialMeetingTimelineEntry,
  PublicBodyRecord,
  PublicMeetingIngestionReport,
  PublicMeetingItemRecord,
  PublicMeetingManualProviderReport,
  PublicMeetingRecord,
  PublicMeetingSourceSeed,
  VoteChoice,
  VoteRecord,
} from "@/lib/public-meetings/types";
import type { CommunitySummary } from "@/types/domain";

export type PublicMeetingAdminDashboard = {
  seedSources: PublicMeetingSourceSeed[];
  publicBodies: PublicBodyRecord[];
  meetings: PublicMeetingRecord[];
  meetingItems: PublicMeetingItemRecord[];
  voteRecords: VoteRecord[];
  publicVoteRecords: VoteRecord[];
  officialActions: OfficialMeetingActionRecord[];
  citizenQuestions: CitizenVoteQuestionRecord[];
  ingestionReport: PublicMeetingIngestionReport | null;
  manualProviderReport: PublicMeetingManualProviderReport[];
  reviewQueues: {
    lowConfidenceItems: PublicMeetingItemRecord[];
    draftQuestions: CitizenVoteQuestionRecord[];
    unmatchedMeetings: PublicMeetingRecord[];
    unmatchedVotes: VoteRecord[];
  };
};

async function readJsonFile<T>(relativePath: string, fallback: T): Promise<T> {
  const selected = installedPublicArtifactPath(relativePath);
  if (!selected) return fallback;
  const filePath = civicJsonPath(absolutePublicMeetingPath(selected));
  if (!filePath) return fallback;
  return readCivicJson<T>(filePath);
}

// Supporting links are published only by the worker. Local full records retain
// the admin queue, and borrow links solely from the same item and source version.
async function readMeetingItems() {
  const full = existsSync(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.meetingItems))
    && installedPublicArtifactPath(PUBLIC_MEETING_PATHS.meetingItems) === PUBLIC_MEETING_PATHS.meetingItems;
  const [runtime, originals] = await Promise.all([
    readJsonFile<PublicMeetingItemRecord[]>(PUBLIC_MEETING_PATHS.meetingItemsRuntime, []).catch(error => {
      if (full) return [];
      throw error;
    }),
    full ? readJsonFile<PublicMeetingItemRecord[]>(PUBLIC_MEETING_PATHS.meetingItems, []) : null,
  ]);
  const published = new Map(runtime.filter(item => item.supporting_documents?.length).map(item => [item.id, item]));
  return (originals ?? runtime).map(item => {
    const match = published.get(item.id);
    if (!match && !item.supporting_documents) return item;
    const original = { ...item };
    delete original.supporting_documents;
    if (!match || !item.source_url || item.source_document_type !== "agenda" || item.parser_status !== "source_excerpt"
      || !item.item_number || !/^[a-f0-9]{64}$/.test(item.source_document_hash ?? "") || item.meeting_id !== match.meeting_id
      || item.item_number !== match.item_number || item.source_url !== match.source_url
      || item.source_document_hash !== match.source_document_hash || !Array.isArray(match.supporting_documents)) return original;
    const links = match.supporting_documents.slice(0, 4).flatMap(link => publicItemDocument(item.source_url!, link?.url) ?? []);
    return links.length ? { ...original, supporting_documents: links } : original;
  });
}

export async function getPublicMeetingAdminDashboard(): Promise<PublicMeetingAdminDashboard> {
  const [
    seedSources,
    publicBodies,
    fullMeetings,
    runtimeMeetings,
    meetingItems,
    voteRecords,
    officialActions,
    citizenQuestions,
    ingestionReport,
    manualProviderReport,
  ] = await Promise.all([
    readJsonFile<PublicMeetingSourceSeed[]>(PUBLIC_MEETING_PATHS.seedSources, []),
    readJsonFile<PublicBodyRecord[]>(PUBLIC_MEETING_PATHS.bodies, []),
    readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_PATHS.meetings, []),
    readJsonFile<PublicMeetingRecord[]>(PUBLIC_MEETING_PATHS.eventsRuntime, []),
    readMeetingItems(),
    readJsonFile<VoteRecord[]>(PUBLIC_MEETING_PATHS.voteRecords, []),
    readJsonFile<OfficialMeetingActionRecord[]>(PUBLIC_MEETING_PATHS.officialActions, []),
    readJsonFile<CitizenVoteQuestionRecord[]>(PUBLIC_MEETING_PATHS.citizenQuestions, []),
    readJsonFile<PublicMeetingIngestionReport | null>(PUBLIC_MEETING_PATHS.ingestionReport, null),
    readJsonFile<PublicMeetingManualProviderReport[]>(PUBLIC_MEETING_PATHS.manualProviderReport, []),
  ]);
  const meetings = calendarMeetings(withListingEvidence(fullMeetings, runtimeMeetings));
  const publicVoteRecords = publicNamedVotes({
    meetingItems, voteRecords,
    officialActions: installedPublicArtifactPath(PUBLIC_MEETING_PATHS.officialActions) && existsSync(absolutePublicMeetingPath(PUBLIC_MEETING_PATHS.officialActions))
      ? officialActions : await readJsonFile<OfficialMeetingActionRecord[]>(PUBLIC_MEETING_PATHS.officialsRuntime, []),
  });
  const itemIds = new Set(meetingItems.map((item) => item.id));
  const meetingIds = new Set(meetings.map((meeting) => meeting.id));

  return {
    seedSources,
    publicBodies: publicBodies.map(calendarBody),
    meetings,
    meetingItems,
    voteRecords,
    publicVoteRecords,
    officialActions,
    citizenQuestions,
    ingestionReport,
    manualProviderReport,
    reviewQueues: {
      lowConfidenceItems: meetingItems.filter((item) => item.confidence_score < 0.65),
      draftQuestions: citizenQuestions.filter((question) => question.status === "draft"),
      unmatchedMeetings: meetings.filter((meeting) => !meetingIds.has(meeting.id) || meeting.public_body_id === "body-unmatched"),
      unmatchedVotes: voteRecords.filter((vote) => !itemIds.has(vote.meeting_item_id) || !vote.official_id),
    },
  };
}

function voteCountSeed(): Record<VoteChoice, number> {
  return { yes: 0, no: 0, abstain: 0, absent: 0, recused: 0, unknown: 0 };
}

function sortNullableDatesDesc(left: string | null, right: string | null) {
  const leftTime = left ? Date.parse(left) : 0;
  const rightTime = right ? Date.parse(right) : 0;
  return rightTime - leftTime;
}

function makeTimelineEntry(
  vote: VoteRecord,
  item: PublicMeetingItemRecord,
  meeting: PublicMeetingRecord | null,
  body: PublicBodyRecord | null,
): OfficialMeetingTimelineEntry {
  return {
    id: vote.id,
    meeting_date: meeting?.meeting_date ?? null,
    public_body_name: body?.name ?? "Public body pending",
    item_title: item.title,
    policy_area: item.policy_area,
    vote: vote.vote,
    result: vote.result,
    source_url: vote.source_url ?? item.source_url ?? meeting?.source_urls[0] ?? null,
    confidence_score: vote.confidence_score,
  };
}

export async function getOfficialMeetingRecordSummary(
  officialName: string,
  jurisdictionName?: string | null,
): Promise<OfficialMeetingRecordSummary> {
  const dashboard = await getPublicMeetingAdminDashboard();
  const itemsById = new Map(dashboard.meetingItems.map((item) => [item.id, item]));
  const meetingsById = new Map(dashboard.meetings.map((meeting) => [meeting.id, meeting]));
  const bodiesById = new Map(dashboard.publicBodies.map((body) => [body.id, body]));
  const normalizedJurisdiction = normalizeName(jurisdictionName);
  const matchedVotes = dashboard.publicVoteRecords.filter((vote) => {
    if (!namesMatch(officialName, vote.official_name) || routineReportingExclusion(itemsById.get(vote.meeting_item_id) ?? {})) return false;
    if (!normalizedJurisdiction) return true;
    const item = itemsById.get(vote.meeting_item_id);
    const meeting = item ? meetingsById.get(item.meeting_id) : null;
    const body = meeting ? bodiesById.get(meeting.public_body_id) : null;
    return !body || normalizeName(`${body.name} ${body.jurisdiction}`).includes(normalizedJurisdiction) || normalizedJurisdiction.includes(normalizeName(body.jurisdiction));
  });
  const timeline = matchedVotes
    .map((vote) => {
      const item = itemsById.get(vote.meeting_item_id);
      if (!item) return null;
      const meeting = meetingsById.get(item.meeting_id) ?? null;
      const body = meeting ? bodiesById.get(meeting.public_body_id) ?? null : null;
      return makeTimelineEntry(vote, item, meeting, body);
    })
    .filter((entry): entry is OfficialMeetingTimelineEntry => Boolean(entry))
    .sort((left, right) => sortNullableDatesDesc(left.meeting_date, right.meeting_date));
  const policyBuckets = new Map<MeetingPolicyArea, Record<VoteChoice, number>>();
  for (const entry of timeline) {
    const bucket = policyBuckets.get(entry.policy_area) ?? voteCountSeed();
    bucket[entry.vote] += 1;
    policyBuckets.set(entry.policy_area, bucket);
  }
  const byPolicyArea: OfficialMeetingPolicySummary[] = [...policyBuckets.entries()]
    .map(([policyArea, counts]) => ({
      policy_area: policyArea,
      ...counts,
      total: counts.yes + counts.no + counts.abstain + counts.absent + counts.recused + counts.unknown,
    }))
    .sort((left, right) => right.total - left.total);
  const matchedItemIds = new Set(matchedVotes.map((vote) => vote.meeting_item_id));
  const matchedQuestionCount = dashboard.citizenQuestions.filter((question) => matchedItemIds.has(question.meeting_item_id)).length;
  const lastUpdatedAt = dashboard.ingestionReport?.generated_at ?? null;

  return {
    official_name: officialName,
    matched_vote_count: matchedVotes.length,
    matched_question_count: matchedQuestionCount,
    by_policy_area: byPolicyArea,
    recent_notable_votes: timeline.slice(0, 5),
    source_backed_timeline: timeline.slice(0, 12),
    citizen_alignment_percent: null,
    last_updated_at: lastUpdatedAt,
  };
}

function bodyMatchesCommunity(body: PublicBodyRecord, community: CommunitySummary) {
  const haystack = normalizeName(`${body.name} ${body.jurisdiction}`);
  const needles = [
    community.name,
    community.primaryJurisdictionName,
    ...community.jurisdictionMatches,
  ].map(normalizeName).filter(Boolean);
  return needles.some((needle) => haystack.includes(needle) || needle.includes(haystack));
}

function bodyIsNevadaStatewideOverlay(body: PublicBodyRecord) {
  const haystack = normalizeName(`${body.name} ${body.jurisdiction}`);
  return (
    (body.level === "state" && normalizeName(body.jurisdiction).includes("nevada")) ||
    haystack.includes("nevada legislature") ||
    haystack.includes("nevada senate") ||
    haystack.includes("nevada assembly") ||
    haystack.includes("state of nevada") ||
    haystack.includes("nevada statewide")
  );
}

function meetingMentionsCommunityLocation(meeting: PublicMeetingRecord, community: CommunitySummary) {
  const haystack = normalizeName(`${meeting.title} ${meeting.meeting_summary ?? ""}`);
  const needles = [
    community.name,
    community.primaryJurisdictionName,
    ...community.jurisdictionMatches,
  ].map(normalizeName).filter(Boolean);
  return needles.some((needle) => haystack.includes(needle));
}

export async function getCommunityMeetingSummary(community: CommunitySummary): Promise<CommunityMeetingSummary> {
  const dashboard = await getPublicMeetingAdminDashboard();
  const [fullMeetingVotingCards, runtimeMeetingVotingCards] = await Promise.all([
    readJsonFile<MeetingVotingCardRecord[]>(PUBLIC_MEETING_PATHS.meetingVotingCards, []),
    readJsonFile<MeetingVotingCardRecord[]>(PUBLIC_MEETING_PATHS.meetingVotingCardsRuntime, []),
  ]);
  const meetingVotingCards = fullMeetingVotingCards.length ? fullMeetingVotingCards : runtimeMeetingVotingCards;
  const publicCases = await getPublicCivicCasesForCommunity(community, 6);
  const matchingBodies = dashboard.publicBodies.filter((body) => bodyMatchesCommunity(body, community));
  const matchingBodyIds = new Set(matchingBodies.map((body) => body.id));
  const statewideBodyIds = new Set(dashboard.publicBodies.filter(bodyIsNevadaStatewideOverlay).map((body) => body.id));
  const matchingMeetings = dashboard.meetings.filter((meeting) => matchingBodyIds.has(meeting.public_body_id));
  const matchingMeetingIds = new Set(matchingMeetings.map((meeting) => meeting.id));
  const matchingItems = dashboard.meetingItems.filter((item) => matchingMeetingIds.has(item.meeting_id));
  const topicsByMeetingId = new Map<string, string[]>();
  const canonicalMeetingId = new Map(dashboard.meetings.flatMap(meeting => [meeting.id, ...(meeting.meeting_alias_ids ?? [])].map(id => [id, meeting.id] as const)));
  for (const item of prioritizePublicMeetingTopics(dashboard.meetingItems)) {
    const meetingId = canonicalMeetingId.get(item.meeting_id) ?? item.meeting_id;
    const topics = topicsByMeetingId.get(meetingId) ?? [];
    const topic = describeMeetingItem(item, item.source_document_type)?.summary ?? item.title;
    if (topic && !topics.includes(topic)) {
      topics.push(topic);
      topicsByMeetingId.set(meetingId, topics.slice(0, 4));
    }
  }
  const itemById = new Map(dashboard.meetingItems.map((item) => [item.id, item]));
  const votingCardByItemId = new Map(meetingVotingCards.map((card) => [card.topic_item_id, card]));
  const meetingById = new Map(dashboard.meetings.map((meeting) => [meeting.id, meeting]));
  const bodyById = new Map(dashboard.publicBodies.map((body) => [body.id, body]));
  const now = Date.now();
  const toUpcomingMeeting = (meeting: PublicMeetingRecord, relationshipScope: "local" | "statewide_overlay") => ({
    id: meeting.id,
    title: meeting.title,
    public_body_name: bodyById.get(meeting.public_body_id)?.name ?? "Public body pending",
    meeting_date: meeting.meeting_date,
    agenda_url: meeting.agenda_url ?? null,
    relationship_scope: relationshipScope,
    major_topics: topicsByMeetingId.get(meeting.id) ?? [],
  });
  const localUpcomingMeetings = matchingMeetings
    .filter((meeting) => {
      return getEventLifecycleStatus({ startsAt: meeting.meeting_date, title: meeting.title, sourceStatus: meeting.meeting_status }, new Date(now)) === "upcoming";
    })
    .sort((left, right) => (Date.parse(left.meeting_date ?? "") || 0) - (Date.parse(right.meeting_date ?? "") || 0))
    .slice(0, 5)
    .map((meeting) => toUpcomingMeeting(meeting, "local"));
  const allStatewideUpcomingMeetings = dashboard.meetings
    .filter((meeting) => statewideBodyIds.has(meeting.public_body_id))
    .filter((meeting) => {
      return getEventLifecycleStatus({ startsAt: meeting.meeting_date, title: meeting.title, sourceStatus: meeting.meeting_status }, new Date(now)) === "upcoming";
    })
    .sort((left, right) => (Date.parse(left.meeting_date ?? "") || 0) - (Date.parse(right.meeting_date ?? "") || 0))
    .map((meeting) => toUpcomingMeeting(meeting, "statewide_overlay"));
  const locallyAccessibleStatewideMeetings = allStatewideUpcomingMeetings.filter((meeting) => {
    const sourceMeeting = meetingById.get(meeting.id);
    return sourceMeeting ? meetingMentionsCommunityLocation(sourceMeeting, community) : false;
  });
  const statewideFallback = localUpcomingMeetings.length || locallyAccessibleStatewideMeetings.length
    ? []
    : allStatewideUpcomingMeetings.slice(0, 5);
  const upcomingMeetings = [...localUpcomingMeetings, ...locallyAccessibleStatewideMeetings, ...statewideFallback]
    .filter((meeting, index, records) => records.findIndex((entry) => entry.id === meeting.id) === index)
    .sort((left, right) => (Date.parse(left.meeting_date ?? "") || 0) - (Date.parse(right.meeting_date ?? "") || 0))
    .slice(0, 8);
  const recentDecisions = dashboard.publicVoteRecords
    .map((vote) => {
      const item = itemById.get(vote.meeting_item_id);
      const votingCard = votingCardByItemId.get(vote.meeting_item_id);
      const meetingId = item?.meeting_id ?? votingCard?.meeting_id;
      if (!meetingId || !matchingMeetingIds.has(meetingId)) return null;
      const meeting = meetingById.get(meetingId) ?? null;
      const body = meeting ? bodyById.get(meeting.public_body_id) ?? null : null;
      return {
        id: vote.id,
        title: item?.title ?? votingCard?.public_title ?? votingCard?.title ?? vote.motion ?? "Recorded public vote",
        public_body_name: body?.name ?? "Public body pending",
        meeting_date: meeting?.meeting_date ?? null,
        result: vote.result,
        source_url: vote.source_url ?? item?.source_url ?? votingCard?.source_url ?? meeting?.source_urls[0] ?? null,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .sort((left, right) => sortNullableDatesDesc(left.meeting_date, right.meeting_date))
    .slice(0, 6);
  const matchingItemIds = new Set(matchingItems.map((item) => item.id));
  const openQuestions = meetingVotingCards
    .filter((card) => matchingItemIds.has(card.topic_item_id) || matchingMeetingIds.has(card.meeting_id))
    .filter((card) => card.review_status === "approved" || card.review_status === "ready")
    .slice(0, 6);
  const recentlyApprovedSpending = matchingItems
    .filter((item) => item.fiscal_impact_summary)
    .sort((left, right) => {
      const leftMeeting = meetingById.get(left.meeting_id);
      const rightMeeting = meetingById.get(right.meeting_id);
      return sortNullableDatesDesc(leftMeeting?.meeting_date ?? null, rightMeeting?.meeting_date ?? null);
    })
    .slice(0, 5);
  const publicCommentOpportunities = upcomingMeetings.filter((meeting) => meeting.agenda_url).map((meeting) => ({ ...meeting }));

  return {
    community_name: community.name,
    matching_public_body_count: matchingBodies.length,
    upcoming_meetings: upcomingMeetings,
    recent_decisions: recentDecisions,
    open_questions: openQuestions,
    recently_approved_spending: recentlyApprovedSpending,
    public_cases: publicCases,
    public_comment_opportunities: publicCommentOpportunities,
    last_updated_at: dashboard.ingestionReport?.generated_at ?? null,
  };
}
