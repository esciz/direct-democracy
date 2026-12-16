import type { CivicEvent, CivicEventHostType, CivicEventKind } from "./types";

export type MeetingCategory = "all" | "schools" | "planning" | "committees" | "council";

export const MEETING_CATEGORIES: ReadonlyArray<{
  value: MeetingCategory;
  label: string;
  description: string;
}> = [
  { value: "all", label: "All meetings & events", description: "Find public meetings and community gatherings." },
  { value: "schools", label: "School boards", description: "School boards and education committees shape classrooms, budgets, and student services." },
  { value: "planning", label: "Planning & zoning", description: "Planning and zoning bodies consider how land, housing, and neighborhoods change." },
  { value: "committees", label: "Committees & boards", description: "Follow subcommittees, advisory boards, and commissions where local decisions take shape." },
  { value: "council", label: "City & county", description: "City councils, county commissions, and supervisors decide local policy and spending." },
];

type MeetingCategoryInput = Pick<CivicEvent, "isOfficialMeeting" | "parentOrganizationEvent" | "eventType" | "civicEventKind" | "hostName" | "hostType">;

const PARENT_ORGANIZATION = /\b(?:pta|pto|ptsa|parent[ -]teacher|parent (?:organization|participation))\b/i;
const SCHOOL_BODY = /\b(?:school(?:s| district)?|board of education|education (?:board|commission|committee|council))\b/i;
const PLANNING_BODY = /\b(?:planning (?:commission|board)|board of adjustment|zoning|land[ -]use|growth management)\b/i;
const SUBORDINATE_BODY = /\b(?:sub[ -]?committees?|committees?|advisory|working[ -]groups?|task[ -]forces?)\b/i;
const COUNCIL_BODY = /\b(?:(?:city|town) council|board of supervisors|(?:board of )?(?:county )?commissioners|county commission)\b/i;
const COMMITTEE_BODY = /\b(?:sub[ -]?committees?|committees?|advisory|commissions?|boards?|councils?|authorit(?:y|ies)|trustees?|districts?|metropolitan planning organization)\b/i;

function normalizeBodyName(value: string) {
  return value.replace(/[_–—]/g, " ").replace(/\s+/g, " ").trim();
}

function categoryForBody(hostName: string, hostType?: CivicEventHostType): Exclude<MeetingCategory, "all"> | null {
  const body = normalizeBodyName(hostName);
  if (PARENT_ORGANIZATION.test(body)) return null;
  const universityBody = hostType === "university" || /\b(?:regents?|university|college)\b/i.test(body);
  if (!universityBody && (hostType === "school" || SCHOOL_BODY.test(body))) return "schools";
  if (PLANNING_BODY.test(body)) return "planning";
  if (SUBORDINATE_BODY.test(body)) return "committees";
  // Specific governing bodies take precedence over the broad words "board" and "commission".
  if (COUNCIL_BODY.test(body)) return "council";
  if (COMMITTEE_BODY.test(body)) return "committees";
  return null;
}

export function normalizeMeetingCategory(value: string | undefined): MeetingCategory {
  return MEETING_CATEGORIES.find((category) => category.value === value)?.value ?? "all";
}

export function getMeetingCategory(event: MeetingCategoryInput): Exclude<MeetingCategory, "all"> | null {
  if (!event.isOfficialMeeting || event.parentOrganizationEvent || (event.eventType !== "official_meeting" && event.eventType !== "public_hearing") || PARENT_ORGANIZATION.test(event.hostName)) return null;
  const bodyCategory = categoryForBody(event.hostName, event.hostType);
  if (bodyCategory) return bodyCategory;
  // Kind is only a fallback. Older records used "trustee" and "commission" too broadly.
  if (event.civicEventKind === "school_board_meeting") return "schools";
  if (event.civicEventKind === "planning_commission_meeting") return "planning";
  if (event.civicEventKind === "city_council_meeting" || event.civicEventKind === "county_commission_meeting") return "council";
  return null;
}

export function matchesMeetingCategory(event: MeetingCategoryInput, category: MeetingCategory) {
  return category === "all" || getMeetingCategory(event) === category;
}

export function inferCivicEventKind(bodyName: string, meetingType?: string | null, hostType?: CivicEventHostType): CivicEventKind {
  const body = normalizeBodyName(bodyName);
  const value = `${body} ${meetingType ?? ""}`.toLowerCase();
  if (PARENT_ORGANIZATION.test(body)) return "community_event";
  if (/\b(?:court|judicial)\b/i.test(body)) return "court_public_hearing";
  if (/\b(?:regents?|university|college)\b/i.test(body) || hostType === "university") return "university_governance_meeting";
  if (/\b(?:legislature|legislative|assembly|senate)\b/i.test(body)) return "legislative_hearing";
  const category = categoryForBody(body, hostType);
  if (category === "schools") return "school_board_meeting";
  if (category === "planning") return "planning_commission_meeting";
  if (category === "council") return /\b(?:county|commissioners)\b/i.test(body) ? "county_commission_meeting" : "city_council_meeting";
  if (category === "committees") return "official_meeting";
  if (/\bhearing\b/.test(value)) return "public_hearing";
  return "official_meeting";
}
