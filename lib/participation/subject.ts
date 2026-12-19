import { getCommunityById, getCommunityByJurisdictionName } from "@/lib/community/communities";
import { civicEventDay, formatCivicEventDate } from "@/lib/events/lifecycle";
import type { CivicEvent } from "@/lib/events/types";
import type { PublicIssueHubSummary } from "@/types/domain";
import { validSubject } from "./forum";

type Meeting = Pick<CivicEvent, "id" | "title" | "startsAt" | "communityId" | "jurisdiction">;
type Issue = Pick<PublicIssueHubSummary, "id" | "issueText" | "plainTitle" | "scope" | "jurisdictionName">;

function placeFor(subject: Meeting | Issue) {
  const issue = "issueText" in subject;
  if (issue && subject.scope === "national") return "united-states";
  if (issue && subject.scope === "state") return "nevada";
  // Derived event IDs can come from substring matching. Resolve the exact
  // name first (North Las Vegas and Las Vegas are separate communities).
  const place = (issue ? subject.jurisdictionName : subject.jurisdiction)
    .trim().replace(/,\s*(?:NV|Nevada)$/i, "").replace(/ School District$/i, "");
  const exact = getCommunityByJurisdictionName(place);
  if (exact) return exact.id;
  if (!issue && subject.communityId) {
    const community = getCommunityById(subject.communityId);
    if (community) return community.id;
  }
  // Platform-wide issue hubs cover multiple Nevada jurisdictions. Do not
  // let them silently pick the viewer's city or the guest default.
  return "nevada";
}

export function subjectDiscussionHref(subject: Meeting | Issue) {
  const issue = "issueText" in subject;
  const source = (issue ? "/issues/" : "/events/") + subject.id;
  const raw = issue ? subject.plainTitle || subject.issueText : subject.title;
  const title = raw.replace(/[\u0000-\u001f\u202a-\u202e]/gu, " ").replace(/\s+/gu, " ").trim();
  const label = title.length > 88 ? title.slice(0, 87).replace(/[\ud800-\udbff]$/, "").trimEnd() + "…" : title;
  const date = !issue && subject.startsAt && civicEventDay(subject.startsAt) ? " (" + formatCivicEventDate(subject.startsAt, true) + ")" : "";
  const q = issue ? `What evidence would help us understand “${label}”?` : `What should residents know about “${label}”${date}?`;
  const params = new URLSearchParams({ communityId: placeFor(subject), q });
  if (validSubject(source)) params.set("source", source);
  return "/discussions?" + params.toString();
}
