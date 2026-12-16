import assert from "node:assert/strict";
import { getMeetingCategory, inferCivicEventKind, matchesMeetingCategory, normalizeMeetingCategory } from "../lib/events/meeting-categories";
import type { CivicEvent } from "../lib/events/types";

type CategoryInput = Parameters<typeof getMeetingCategory>[0];

function meeting(hostName: string, overrides: Partial<CategoryInput> = {}): CategoryInput {
  return {
    hostName,
    hostType: "city",
    isOfficialMeeting: true,
    eventType: "official_meeting",
    civicEventKind: inferCivicEventKind(hostName),
    ...overrides,
  };
}

const cases: Array<[string, ReturnType<typeof getMeetingCategory>]> = [
  ["Carson City School District Board of Trustees", "schools"],
  ["State Board of Education", "schools"],
  ["School Safety Advisory Committee", "schools"],
  ["University School of Medicine Advisory Board", "committees"],
  ["Planning Commission", "planning"],
  ["Board of Zoning Appeals", "planning"],
  ["Washoe County Board of Adjustment", "planning"],
  ["Growth Management and Planning Commission", "planning"],
  ["Subcommittee on Taxation", "committees"],
  ["Reno City Council Finance Committee", "committees"],
  ["Board of Supervisors Budget Advisory Committee", "committees"],
  ["County Commission Housing Working Group", "committees"],
  ["Local Emergency Planning Committee", "committees"],
  ["Carson Area Metropolitan Planning Organization", "committees"],
  ["Library Board of Trustees", "committees"],
  ["Regional Transportation Commission", "committees"],
  ["Nevada Tax Commission", "committees"],
  ["Open Space Advisory Committee", "committees"],
  ["Board of County Commissioners", "council"],
  ["Clark County Commission", "council"],
  ["Reno City Council", "council"],
  ["Carson City Board of Supervisors", "council"],
  ["Bordewich Elementary PTO", null],
  ["School and Parent Participation", null],
];
for (const [body, category] of cases) assert.equal(getMeetingCategory(meeting(body)), category, body);

// Legacy kinds must not turn library trustees into a school board or every commission into county government.
assert.equal(getMeetingCategory(meeting("Library Board of Trustees", { civicEventKind: "school_board_meeting" })), "committees");
assert.equal(getMeetingCategory(meeting("Regional Transportation Commission", { civicEventKind: "county_commission_meeting" })), "committees");
assert.equal(getMeetingCategory(meeting("Local Emergency Planning Committee", { civicEventKind: "planning_commission_meeting" })), "committees");
assert.equal(inferCivicEventKind("Library Board of Trustees"), "official_meeting");
assert.equal(inferCivicEventKind("Regional Transportation Commission"), "official_meeting");
assert.equal(inferCivicEventKind("Reno City Council Finance Committee"), "official_meeting");
assert.equal(inferCivicEventKind("Carson City Board of Supervisors", "School budget hearing"), "city_council_meeting");
assert.equal(inferCivicEventKind("Nevada Supreme Court", "Public hearing"), "court_public_hearing");
assert.equal(inferCivicEventKind("Board of Regents", null, "university"), "university_governance_meeting");
assert.equal(inferCivicEventKind("Senate Finance Committee"), "legislative_hearing");

// Classification uses the body, never the agenda's school-related topic or a community event's name.
const councilSchoolBudget = { ...meeting("Reno City Council"), title: "School budget discussion", relatedIssueLabels: ["Schools"] };
assert.equal(getMeetingCategory(councilSchoolBudget), "council");
assert.equal(getMeetingCategory(meeting("School Board Candidate Forum", { isOfficialMeeting: false, eventType: "forum" })), null);
assert.equal(getMeetingCategory(meeting("School Board Candidate Forum", { eventType: "forum" })), null);
assert.equal(getMeetingCategory(meeting("Carson City School District", { parentOrganizationEvent: true })), null);
assert.equal(getMeetingCategory(meeting("School District PTO", { hostType: "school" })), null);
assert.equal(getMeetingCategory(meeting("County Elections Board", { eventType: "election_deadline" })), null);
assert.equal(getMeetingCategory(meeting("School Board", { eventType: "community_event" })), null);

const mixed = [meeting("Library Board of Trustees"), councilSchoolBudget, meeting("School Board"), meeting("PTO", { isOfficialMeeting: false })];
assert.equal(mixed.filter((event) => matchesMeetingCategory(event, "all")).length, 4);
assert.deepEqual(mixed.filter((event) => matchesMeetingCategory(event, "schools")).map((event) => event.hostName), ["School Board"]);
assert.equal(normalizeMeetingCategory("schools"), "schools");
assert.equal(normalizeMeetingCategory("made-up"), "all");
assert.equal(normalizeMeetingCategory(undefined), "all");
// Existing typed callers need no new fields for category filtering.
const eventInput = meeting("Planning Commission") satisfies Pick<CivicEvent, keyof CategoryInput>;
assert.equal(matchesMeetingCategory(eventInput, "planning"), true);

console.log("Meeting category checks passed: named bodies, legacy misclassifications, community exclusions, and category filtering.");
