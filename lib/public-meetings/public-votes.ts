import { isMeetingMinutesSource } from "./meeting-text-evidence";
import { getPublicMeetingItems } from "./public-record-eligibility";
import type { OfficialMeetingActionRecord, PublicMeetingItemRecord, VoteRecord } from "./types";

type ParsedVote = VoteRecord & {
  meeting_id?: string; evidenceType?: string; inference_rule?: string | null;
  needs_roll_call_review?: boolean; review_status?: string; action_type?: string;
};

// Keep raw roster-based hypotheses and motion metadata in the operator queue.
// A public named vote requires direct evidence AND a reviewed identity for the
// same choice, document, topic and meeting. Multiple mentions count once.
export function publicNamedVotes(data: {
  voteRecords: ParsedVote[];
  officialActions: OfficialMeetingActionRecord[];
  meetingItems: PublicMeetingItemRecord[];
}): VoteRecord[] {
  if (!data.officialActions.length) return [];
  const items = new Map(getPublicMeetingItems(data.meetingItems).filter(item => item.parser_status === "parsed").map(item => [item.id, item]));
  const choices: Record<string, string> = { VOTE_YES: "yes", VOTE_NO: "no", ABSTAIN: "abstain", ABSENT: "absent" };
  const byPerson = new Map<string, OfficialMeetingActionRecord[]>();
  for (const action of data.officialActions) {
    if (!choices[action.action_type] || action.review_status !== "approved" || action.needs_review ||
      !action.official_id || !action.source_url || !action.official_name_raw?.trim() ||
      !(action.confidence >= 0.82 || (action.match_confidence ?? 0) >= 0.88) ||
      items.get(action.topic_item_id)?.meeting_id !== action.meeting_id) continue;
    const key = JSON.stringify([action.topic_item_id, action.official_id]);
    byPerson.set(key, [...(byPerson.get(key) ?? []), action]);
  }
  const votes = new Map<string, VoteRecord>();
  for (const vote of data.voteRecords) {
    if (!vote.official_id || !vote.source_url || vote.needs_roll_call_review || vote.inference_rule ||
      !["inline_named_vote", "explicit_roll_call_group"].includes(vote.evidenceType ?? "") ||
      /review|reject|unmatched|suggested|pending/i.test(vote.review_status ?? "")) continue;
    const key = JSON.stringify([vote.meeting_item_id, vote.official_id]);
    const actions = byPerson.get(key);
    if (!actions || actions.some(a => choices[a.action_type] !== vote.vote)) continue;
    const action = actions.find(a => a.meeting_id === vote.meeting_id && a.action_type === vote.action_type && a.source_url === vote.source_url);
    if (action && items.get(vote.meeting_item_id)?.source_url === vote.source_url && isMeetingMinutesSource({ source_url: vote.source_url,
      source_document_type: items.get(vote.meeting_item_id)?.source_document_type })) votes.set(key, { ...vote, official_name: action.official_name_raw });
  }
  return [...votes.values()];
}
