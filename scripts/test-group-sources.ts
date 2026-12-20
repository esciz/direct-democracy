import assert from "node:assert/strict";
import { projectMeetings } from "../lib/ai/meeting-index";
import { meetingIndex } from "../lib/ai/meetings";
import { GUEST_BROWSE_USER_ID } from "../lib/auth/constants";
import { canUserVote } from "../lib/auth/guards";
import { getVotingQuestionWindow } from "../lib/feed/quick-votes";
import { civicSources, meetingSources, publicRollCall } from "../lib/organizing/sources";
import { publicGroupNews, publicGroupPetition } from "../lib/organizing/sources-db";
import { publicSourceId, publicSourceUrl } from "../lib/organizing/sources-links";
import type { AuthUser } from "../types/domain";

for (const url of ["//other.net/path", "http://nv.gov", "https://127.1", "https://news.test",
  "https://guest:pass@nv.gov", "https://localhost", "javascript:alert(1)", "https://nv.gov\\@private"]) {
  assert.equal(publicSourceUrl(url), false);
}
for (const id of ["x?url=x", "../path", "demo-story", "seed_candidate", "id#x", "x".repeat(161)]) {
  assert.equal(publicSourceId(id), false);
}

// Notices must come from the registered public body, contain the exact calendar
// URL and clear the review gates. Adding an agenda keeps the same event ID.
const body = { id: "regents", name: "Board of Regents", level: "university", active: true,
  jurisdiction: "Nevada System of Higher Education", seed_source_id: "nshe-board-of-regents" };
const notice = { id: "meeting-regents", title: "Regents budget", public_body_id: body.id,
  governing_body: body.name, jurisdiction: body.jurisdiction, meeting_date: "2027-01-05", ingestion_status: "parsed",
  source_urls: ["https://nshe.nevada.edu/regents/upcoming-meetings/"] };
function calendar(changes: object = {}) {
  return projectMeetings({ bodies: [body], events: [{ ...notice, ...changes }], votes: [], items: [], actions: [] });
}
const registered = calendar();
assert(!registered.agendas.some(a => a.meetingId === notice.id));
const event = meetingSources("nevada", registered, "2027-01-05")[0];
assert.equal(event.href, "/events/meeting-regents");
assert.match(event.detail, /Agenda pending/);
const agenda = meetingSources("nevada", calendar({ agenda_url: "https://nshe.nevada.edu/regents/agenda.pdf" }), "2027-01-05")[0];
assert.equal(agenda.id, event.id);
assert.match(agenda.detail, /Agenda available/);
assert.equal(meetingSources("nevada", registered, "2027-01-06").length, 0);
assert.equal(meetingSources("reno", registered, "2027-01-04").length, 0);
for (const change of [{ private: true }, { source_method: "manual_fixture" }, { review_status: "pending_review" },
  { meeting_status: "cancelled" }, { title: "Postponed" }, { ingestion_status: "needs_review" }, { id: "../x" },
  { jurisdiction: "Reno" }, { source_urls: ["https://nshe.nevada.edu/not-on-registry"] }]) {
  assert.equal(calendar(change).calendar.length, 0);
}

const release = meetingIndex();
const canvass = release.votes.filter(row => row.date === "2026-11-13" && row.jurisdiction === "Washoe County, NV" && row.item === "5");
assert.equal(canvass.length, 2);
const pair = { calendar: [], votes: canvass };
const day = "2026-11-13";
const decisions = meetingSources("washoe-county", pair, day);
assert.equal(decisions.length, 1);
assert.equal(meetingSources("reno", pair, day).length, 0);
assert.equal(meetingSources("washoe-county", pair, "2026-11-12").length, 0);
assert.equal(meetingSources("washoe-county", { ...pair, votes: [...canvass, { ...canvass[0], vote: "Yes" }] }, day).length, 0);
assert.equal(meetingSources("washoe-county", { ...pair, votes: canvass.map(v => ({ ...v, meetingId: "meeting-linked" })) }, day)[0].id, decisions[0].id);
const decisionId = decisions[0].href.split("/").at(-1)!;
assert.deepEqual(publicRollCall(decisionId)?.choices, [["Clark", "No"], ["Herman", "No"]]);
assert.equal(publicRollCall("rollcall-../unknown"), null);

// Never initialize Prisma. This in-memory adapter implements reads only.
// Assert the database predicates and projections alongside the visible output.
const date = new Date("2026-02-19T03:00:00Z");
const jurisdiction = { name: "Reno" };
const petition = { id: "p1", creatorId: "private-author", title: "Improve parks", status: "ACTIVE", jurisdiction, createdAt: date };
const news = { id: "article", title: "Taylor Lane&#8217;s public hearing", publishedAt: date, sourceName: "City",
  url: "https://www.reno.gov/hearing", targetType: "OFFICIAL", targetId: "official1", official: { id: "official1", fullName: "Lane, Taylor", jurisdiction } };
const question = { id: "q1", questionText: "Should we fund the project?", createdAt: date,
  updatedAt: date, jurisdiction, scope: "local", affectedGroups: [], sourceUrl: "https://www.reno.gov/project" };
let open = true, published = true, disabled = false, fail = false, questionCalls = 0;
let expectedUser: string | null = null;
const reviewed = { in: ["approved", "verified"] };
const empty = { findMany: async () => [] };
const db = {
  election: empty, candidate: empty, ballotQuestion: empty,
  petition: {
    async findMany({ where, select, take }: {
      where: { organizationId: null; status: object; creator: object; id?: string }; select: object; take: number;
    }) {
      assert.equal(where.organizationId, null);
      assert.deepEqual(where.status, { in: ["ACTIVE", "ELIGIBLE_FOR_COSPONSORSHIP"] });
      assert.deepEqual(where.creator, { isAnonymousPublic: false, role: { in: ["citizen", "trustedCitizen", "verified_resident"] } });
      assert(!("body" in select || "summary" in select || "signatures" in select));
      assert.equal(take, where.id ? 1 : 24);
      return open ? [petition] : [];
    },
  },
  identityAccount: {
    async findMany({ where }: { where: { status: string; disabledAt: null; emailVerificationStatus: string } }) {
      assert.equal(where.status, "active");
      assert.equal(where.disabledAt, null);
      assert.equal(where.emailVerificationStatus, "verified");
      return [{ userId: petition.creatorId, email: "private@resident.org", status: "active",
        emailVerificationStatus: "verified", disabledAt: disabled ? date : null }];
    },
  },
  newsMention: {
    async findMany({ where }: { where: { reviewStatus: object; publishedAt: { lte: Date }; OR: { targetType: string }[] } }) {
      if (fail) throw new Error("unavailable");
      assert.deepEqual(where.reviewStatus, reviewed);
      assert(where.publishedAt.lte instanceof Date);
      assert.deepEqual(where.OR.map(o => o.targetType), ["CANDIDATE", "OFFICIAL"]);
      return published ? [news, { ...news, id: "repeat", url: news.url + "#mention" },
        { ...news, id: "irrelevant", title: "City triathlon results", url: news.url + "/sports" },
        { ...news, id: "substring", title: "Taylor Laney wins race", url: news.url + "/race" }] : [];
    },
  },
  voteQuestion: {
    async count({ where }: { where: { id?: string; generatedFromRealData: boolean; reviewStatus: object; OR: object[]; AND: object[] } }) {
      questionCalls++;
      assert(where.generatedFromRealData);
      assert.deepEqual(where.reviewStatus, reviewed);
      assert.match(JSON.stringify(where.AND), /BALLOT_MEASURE/);
      assert.match(JSON.stringify(where.OR), /Reno/);
      assert.doesNotMatch(JSON.stringify(where.OR), /Las Vegas/);
      return !where.id || where.id === "q1" ? 1 : 0;
    },
    async findMany({ where, select, include }: {
      where: { id?: string; jurisdiction: { name: { in: string[] } }; generatedFromRealData: boolean; reviewStatus: object; AND: object[] };
      select?: object; include?: { responses: { where: { userId: unknown } } };
    }) {
      assert(where.generatedFromRealData);
      assert.deepEqual(where.reviewStatus, reviewed);
      assert.match(JSON.stringify(where.AND), /BALLOT_MEASURE/);
      if (select) {
        assert(!("responses" in select));
        assert.deepEqual(where.jurisdiction.name.in, ["Reno", "Reno, Nevada", "Reno, NV"]);
        return [question, { ...question, id: "fixture-q2" }, { ...question, id: "q3", sourceUrl: "file:///private" }];
      }
      assert.deepEqual(include?.responses.where.userId, expectedUser ?? { in: [] });
      return [{ ...question, responses: [] }];
    },
  },
};

async function verify() {
  assert.deepEqual(await civicSources("missing-community"), { partial: true, items: [] });
  const catalog = await civicSources("reno");
  assert.equal(catalog.partial, false);
  const rows = catalog.items.filter(row => !["event", "decision"].includes(row.kind));
  assert.deepEqual(rows.map(row => row.href), ["/voting?question=q1", "/news/mention-article", "/petitions/p1"]);
  assert(rows.every(row => /^[a-z]+-[a-f0-9]{64}$/.test(row.id) && row.date === "2026-02-18"));
  assert.doesNotMatch(JSON.stringify(rows), /private|https:|responses|signature/);
  assert.equal((await publicGroupPetition("p1"))?.title, petition.title);
  assert.equal((await publicGroupNews("article"))?.url, news.url);
  assert.equal(rows.find(row=>row.kind==="news")?.title,"Taylor Lane’s public hearing");
  assert.equal(await publicGroupNews("../article"), null);
  disabled = true;
  assert.equal(await publicGroupPetition("p1"), null);
  disabled = false;
  open = false;
  published = false;
  assert.equal(await publicGroupPetition("p1"), null);
  assert.equal(await publicGroupNews("article"), null);
  fail = true;
  const incomplete = await civicSources("reno");
  assert(incomplete.partial);
  assert(incomplete.items.some(row => row.kind === "vote"));
  assert(!incomplete.items.some(row => ["news", "petition"].includes(row.kind)));

  const guest = { id: GUEST_BROWSE_USER_ID, role: "citizen", profileUserId: null, verificationState: "unverified",
    primaryCommunityId: "reno", jurisdictionName: "Reno", isVerifiedVoter: false } as AuthUser;
  const queue = { filter: "all", index: 0 } as const;
  assert.equal(canUserVote(guest), false);
  assert.equal((await getVotingQuestionWindow(guest, { ...queue, question: "../q1" })).total, 0);
  assert.equal(questionCalls, 0);
  assert.equal((await getVotingQuestionWindow(guest, { ...queue, question: "expired" })).activeQuestion, null);
  assert.equal((await getVotingQuestionWindow(guest, { ...queue, question: "q1" })).activeQuestion?.userAnswer, null);
  expectedUser = "viewer-profile";
  const user = { ...guest, id: "viewer", profileUserId: expectedUser, isVerifiedVoter: true };
  assert.equal(canUserVote(user), true);
  assert.equal((await getVotingQuestionWindow(user, { ...queue, question: "q1" })).activeQuestion?.id, "q1");
  assert.equal((await getVotingQuestionWindow(user, queue)).activeQuestion?.id, "q1");
  console.log("Group sources passed: public calendar, named votes, jurisdiction scope, safe links, privacy, withdrawals and voting eligibility.");
}

const original = globalThis.prisma;
globalThis.prisma = db as unknown as typeof globalThis.prisma;
verify().finally(() => { globalThis.prisma = original; }).catch(error => { console.error(error); process.exitCode = 1; });
