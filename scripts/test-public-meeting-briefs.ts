import assert from "node:assert/strict";
import { describeMeetingItem, meetingCitation, meetingHighlights, meetingItemSummaryFields, moneyReferences } from "@/lib/public-meetings/meeting-brief";
import { recordedItemOutcome } from "@/lib/public-meetings/evidence-review";
import { publicNamedVotes } from "@/lib/public-meetings/public-votes";
import { parseMeetingVotingCardFinancialImpact } from "@/lib/public-meetings/financial-impact";
import { buildMeetingVotingCards } from "@/lib/public-meetings/voting-cards";
import type { OfficialMeetingActionRecord, PublicMeetingItemRecord, PublicMeetingRecord, VoteRecord } from "@/lib/public-meetings/types";

const agenda = "https://example.gov/agenda.pdf?edition=3";
const minutes = "https://example.gov/minutes.pdf";
const meeting = { id: "public", meeting_date: "2026-06-04", agenda_url: agenda, minutes_url: minutes } as PublicMeetingRecord;
function topic(source: string, overrides: Partial<PublicMeetingItemRecord> = {}): PublicMeetingItemRecord {
  return {
    id: "item", meeting_id: meeting.id, item_number: "10.a", source_text: source, source_url: agenda,
    source_document_type: "agenda", source_method: "automated_archive", title: source, one_sentence_summary: source,
    item_type: "action", parser_status: "source_excerpt", confidence_score: 0.72, source_page: 4, affected_groups: [],
    ...overrides,
  } as PublicMeetingItemRecord;
}
const agreement = topic("10.a For Possible Action: Discussion and possible action regarding an interlocal agreement (&ldquo;Agreement&rdquo;) between the state and Example City concerning the management and cost sharing of the voter registration system, effective upon approval through June 30, 2028, for $25,000 per fiscal year and up to $20,000 for the term of the Agreement, for a total amount not to exceed $70,000 for the term of the Agreement. (Staff, office@example.gov) Click Here for Staff Report");
const brief = describeMeetingItem(agreement, "agenda")!;
assert.match(brief.summary, /would share the cost of managing the voter registration system/);
assert.match(brief.detail!, /through June 30, 2028/);
assert.match(brief.question!, /voter records/);
assert.deepEqual(brief.amounts, ["$25,000 per fiscal year", "up to $20,000 for the term of the Agreement", "total amount not to exceed $70,000 for the term of the Agreement"]);
assert.doesNotMatch(JSON.stringify(brief), /@|&ldquo;|click here|approved|\$115,000/i);
assert.equal(meetingItemSummaryFields(agreement, "agenda").one_sentence_summary, brief.summary);
assert.equal(meetingCitation(agreement), agenda + "#page=4");
assert.equal(meetingCitation({ source_url: agenda + "#agenda", source_page: 7 }), agenda + "#agenda");
assert.equal(meetingCitation({ source_url: "file:///private/page.pdf", source_page: 1 }), null);
assert.equal(meetingCitation({ source_url: "https://a:b@example.gov/doc", source_page: 1 }), null);
assert.equal(meetingCitation({ source_url: agenda, source_page: null }), agenda);
assert.deepEqual(moneyReferences("from $25.40 to $44.95, up to $1.25 million"), ["from $25.40", "to $44.95", "up to $1.25 million"]);
const single = topic("10.a For Possible Action: Discussion and possible action regarding authorization to purchase fencing for the park, for a total not to exceed amount of $148,919.80.");
assert.match(describeMeetingItem(single, "agenda")!.summary, /buy fencing for the park, for up to \$148,919\.80\./);
const software = topic("10.a For Possible Action: Discussion and possible action regarding a proposed contract with Example Inc. for the implementation of eCourt, an online filing, e-payment and case management software program system, and related licenses and document hosting services for three municipal courts in the district, for a total amount not to exceed $2,259,689 during a term of 5 years.");
const softwareBrief = describeMeetingItem(software, "agenda")!;
assert.match(softwareBrief.summary, /implement eCourt for online filing, e-payment and case management/);
assert.deepEqual(softwareBrief.amounts, ["total amount not to exceed $2,259,689 during a term of 5 years"]);
const proposal = topic("10.a Approve a renewal of the contract previously approved in 2022. If approved, the new fee would apply in July.", { parser_status: "parsed", vote_outcome: "approved in 2022", confidence_score: 0.96 });
const [card] = buildMeetingVotingCards({ items: [proposal], meetings: [meeting], bodies: [], officialActions: [] });
assert.equal(card.outcome_text, null);
assert.notEqual(card.outcome_status, "approved");
assert.doesNotMatch(card.question_text, /approve approve|approve approved/i);
assert.equal(recordedItemOutcome(proposal, meeting), null);
const motion = topic("10.a Review the park contract. Motion carried unanimously.", { source_url: minutes, source_document_type: "minutes", vote_outcome: "Motion carried unanimously.", parser_status: "parsed" });
assert.equal(recordedItemOutcome(motion, meeting), motion.vote_outcome);
assert.equal(recordedItemOutcome({ ...motion, parser_status: "source_excerpt" }, meeting), null);
assert.equal(recordedItemOutcome({ ...motion, source_url: agenda }, meeting), null);
assert.equal(describeMeetingItem(topic("10.a Public comment on a $5,000 grant"), "minutes"), null);
assert.equal(describeMeetingItem(topic("10.a Approve the $15,000 park contract. 10.b For Possible Action: Approve a $9,000 grant."), "agenda"), null);
assert.equal(describeMeetingItem(topic("10.a Approve a contract. Motion carried."), "agenda"), null);
assert.equal(describeMeetingItem(topic("10.a Approve a contract – for discussion only."), "agenda")?.label, "Discussion only");
assert.equal(meetingHighlights([agreement, agreement, { ...single, source_method: "manual_fixture" }, { ...single, confidence_score: 0.4 }, { ...single, parser_status: "needs_review" }]).length, 1);
assert.equal(describeMeetingItem({ ...agreement, parser_status: "partially_parsed" }, "board_packet"), null);
assert.deepEqual(moneyReferences("$25,000 per fiscal year for licensing and maintenance, and up to $20,000 for the term of the agreement for data usage, for a total of $70,000."), ["$25,000 per fiscal year for licensing and maintenance", "up to $20,000 for the term of the agreement for data usage", "$70,000"]);
const context = parseMeetingVotingCardFinancialImpact({ sourceText: agreement.source_text });
assert.equal(context?.amount, null);
assert.equal(context?.needs_review, true);
assert.notEqual(parseMeetingVotingCardFinancialImpact({ sourceText: "No increase in fees. Estimated budget $5,000." })?.direct_tax_impact, "stated");
const vote = { id: "vote", motion: null, result: null, vote_text: "Recorded yes", confidence_score: 0.9, source_page: 1, meeting_id: motion.meeting_id, meeting_item_id: motion.id, vote: "yes", action_type: "VOTE_YES", source_url: minutes,
  evidenceType: "inline_named_vote", official_id: "member", official_name: "Unreviewed" } as VoteRecord & { evidenceType: string };
const action = { meeting_id: motion.meeting_id, topic_item_id: motion.id, official_id: "member", official_name_raw: "Confirmed name",
  confidence: 0.94, review_status: "approved", source_url: minutes, action_type: "VOTE_YES" } as OfficialMeetingActionRecord;
const input = { meetingItems: [motion], voteRecords: [vote, vote], officialActions: [action] };
assert.deepEqual(publicNamedVotes(input).map(row => row.official_name), ["Confirmed name"]);
for (const evidenceType of ["motion_mover", "aggregate_full_roster_match", "unanimous_with_attendance_roster"]) {
  assert.deepEqual(publicNamedVotes({ ...input, voteRecords: [{ ...vote, evidenceType }] }), []);
}
assert.deepEqual(publicNamedVotes({ ...input, officialActions: [action, { ...action, action_type: "VOTE_NO" }] }), []);
assert.deepEqual(publicNamedVotes({ ...input, officialActions: [{ ...action, source_url: agenda }] }), []);
assert.deepEqual(publicNamedVotes({ ...input, voteRecords: [{ ...vote, source_url: agenda }], officialActions: [{ ...action, source_url: agenda }] }), []);
assert.notEqual(parseMeetingVotingCardFinancialImpact({ sourceText: "New contract for $5,000 at the existing hourly rate." })?.direct_tax_impact, "stated");
assert.equal(recordedItemOutcome({ ...motion, source_text: "The motion previously approved unanimously concerned park access.", vote_outcome: "approved unanimously" }, meeting), null);
console.log("Meeting briefs passed: sourced proposals, amounts and terms, page links, fallback, review holds, outcomes and direct named votes.");
