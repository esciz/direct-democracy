/** Offline regression tests. Run with node --import tsx scripts/test-vote-profile-identity.ts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as sourceLinks from "@/lib/organizing/sources-links";
import * as session from "@/lib/auth/session";
import type { AuthUser, VoteAnswer } from "@/types/domain";

// The real action, mapper and recorder run together, with no database or live session.
function load<T>(path: string, modules: Record<string, unknown>): T {
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (key: string) => {
    assert.ok(Object.hasOwn(modules, key), "Unexpected import " + key);
    return modules[key];
  } });
  return exports as T;
}

type Filter = {
  id?: string;
  generatedFromRealData: boolean;
  reviewStatus: { in: string[] };
  sourceUrl: { not: null };
  responses?: { some: { userId: string } };
};
function checkPublic(where: Filter) {
  assert.equal(where.generatedFromRealData, true);
  assert.equal(where.reviewStatus.in.join(","), "approved,verified");
  assert.equal(where.sourceUrl.not, null);
}
type Read = { where: Filter; include: { responses: true | { where: { userId: string | { in: string[] } } } } };
type Response = { userId: string; questionId: string; answer: VoteAnswer; provenance: string; countsInAnalytics: boolean };

async function main() {
  const legacy = session.getAllSeedUsers().find(u => u.isVerifiedVoter)!;
  const linked: AuthUser = { ...legacy, id: "identity-id", profileUserId: "profile-id" };
  let viewer = linked;
  const timestamp = new Date("2026-01-05T12:00:00Z");
  const question = {
    id: "q", questionText: "Fund the park?", scope: "state", category: "services",
    jurisdiction: { name: "Nevada" }, jurisdictionId: "nv", sourceUrl: "https://example.org/record",
    generatedFromRealData: true, reviewStatus: "approved", affectedGroups: [], createdAt: timestamp, updatedAt: timestamp,
  };
  // A different row happens to use the login ID. It must never be the viewer's vote.
  const rows: Response[] = [{ userId: linked.id, questionId: "q", answer: "skip", provenance: "real_participant", countsInAnalytics: true }];
  const userWrites: string[] = [];
  let updates = 0;
  function read({ where, include }: Read) {
    checkPublic(where);
    const filter = include.responses === true ? undefined : include.responses.where.userId;
    if (typeof filter === "object") assert.equal(filter.in.length, 0);
    const responses = rows.filter(row => filter === undefined || row.userId === filter)
      .map(row => ({ ...row, updatedAt: timestamp }));
    if (where.responses) assert.equal(where.responses.some.userId, viewer.profileUserId ?? viewer.id);
    return { ...question, responses };
  }
  const prisma = {
    jurisdiction: { findFirst: async () => ({ id: "nv" }) },
    user: { upsert: async ({ where }: { where: { id: string } }) => userWrites.push(where.id) },
    voteQuestion: {
      findFirst: async (args: Read) => {
        assert.equal(args.where.id, "q");
        return read(args);
      },
      findMany: async (args: Read) => [read(args)],
      count: async () => 1,
      findUnique: async () => { updates++; return null; },
    },
    voteResponse: {
      upsert: async ({ where, create, update }: {
        where: { userId_questionId: { userId: string; questionId: string } }; create: Response; update: Partial<Response>;
      }) => {
        const key = where.userId_questionId;
        assert.equal(key.userId, viewer.profileUserId ?? viewer.id);
        assert.equal(create.userId, key.userId);
        assert.equal(create.questionId, key.questionId);
        const existing = rows.find(r => r.userId === key.userId && r.questionId === key.questionId);
        if (existing) Object.assign(existing, update);
        else rows.push(create);
      },
      findMany: async ({ where }: { where: { userId: string; question: Filter } }) => {
        assert.equal(where.userId, viewer.profileUserId);
        checkPublic(where.question);
        return rows.filter(r => r.userId === where.userId).map(r => ({
          ...r, updatedAt: timestamp, question: { ...question, id: r.questionId },
        }));
      },
    },
  };

  const modules: Record<string, unknown> = {
    "node:fs": {}, "node:fs/promises": {},
    "@prisma/client": { VoteAnswer: { yes: "yes", no: "no", skip: "skip" } },
    "@/lib/auth/session": session,
    "@/lib/auth/guards": { canUserVote: (user: AuthUser) => {
      assert.equal(user.id, viewer.id, "Authorization uses the login identity");
      return user.isVerifiedVoter;
    } },
    "@/lib/community/communities": {
      getDefaultCommunityForUser: () => ({ id: "test" }), getLocalCommunityBundle: () => ({ jurisdictionNames: ["Nevada"] }),
    },
    "@/lib/community/membership": {}, "@/lib/issue-positions/store": {}, "@/lib/public-meetings/financial-impact": {},
    "@/lib/public-meetings/shared": {}, "@/lib/votes/presentation": {},
    "@/lib/organizing/sources-links": sourceLinks,
    "@/lib/prisma": { prisma },
    "@/lib/feed/current-election-questions": { currentElectionQuestionWhere: async () => ({}) },
    "@/lib/server/auth-session": { getCurrentUser: async () => viewer },
    "next/navigation": { redirect: (url: string) => { throw new Error(url); } },
  };
  const feed = load<typeof import("@/lib/feed/quick-votes")>("lib/feed/quick-votes.ts", modules);
  modules["@/lib/feed/quick-votes"] = feed;
  const recorder = load<typeof import("@/lib/feed/vote-recording")>("lib/feed/vote-recording.ts", modules);
  modules["@/lib/feed/vote-recording"] = recorder;
  const actions = load<typeof import("@/lib/feed/vote-actions")>("lib/feed/vote-actions.ts", modules);
  const submit = (answer: VoteAnswer) => actions.submitQuickVoteInline({ questionId: "q", answer });
  const window = () => feed.getVotingQuestionWindow(viewer, { filter: "all", index: 0 });

  assert.equal((await feed.getDailyVoteExperience(viewer)).progress.answered, 0);
  const first = await submit("yes");
  assert.equal(first.question?.userAnswer, "yes");
  assert.equal(first.question?.previousUserVote, null);
  const edited = await submit("no");
  assert.equal(edited.question?.previousUserVote, "yes");
  assert.equal(edited.question?.userAnswer, "no");
  assert.equal(rows[0].answer, "skip");
  assert.equal(rows.length, 2);
  assert.equal(updates, 2);
  assert.equal((await feed.getDailyVoteExperience(viewer)).remainingQuestions, 0);
  assert.equal((await feed.getVotingLibrary(viewer))[0].userAnswer, "no");
  assert.equal((await window()).activeQuestion?.userAnswer, "no");
  rows.push({ ...rows[1], questionId: "old" });
  assert.equal((await feed.getVotingHistoryForUser(viewer)).map(x => x.id).join(","), "q,old");
  assert.equal((await feed.getVotingHistoryForUser(viewer))[0].userAnswer, "no");

  viewer = { ...linked, isVerifiedVoter: false, verificationState: "unverified" };
  assert.equal((await submit("yes")).ok, false);
  viewer = { ...linked, profileUserId: null };
  assert.match((await submit("yes")).message ?? "", /linked profile/);
  assert.equal((await feed.getVotingHistoryForUser(viewer)).length, 0);
  assert.equal((await window()).activeQuestion?.userAnswer, null);
  assert.equal((await feed.getQuickVoteCardsForUser(viewer))[0].userAnswer, null);
  const form = new FormData();
  form.set("answer", "yes");
  form.set("questionId", "q");
  form.set("userId", "profile-id");
  await assert.rejects(actions.submitQuickVote(form), /voteError=profile/);
  assert.equal(rows.length, 3);
  assert.equal(updates, 2);
  assert.equal(userWrites.length, 0);

  viewer = legacy;
  const seed = await recorder.recordSourceBackedCivicVoteForUser(viewer, "q", "yes", { countsInAnalytics: false });
  assert.equal(seed.ok, true);
  assert.deepEqual(userWrites, [legacy.id], "Only a seed may use the legacy user upsert");
  assert.equal(rows.at(-1)?.countsInAnalytics, false);
  console.log("Voting profile identity, vote changes, queue, library, history and unlinked-account guards passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
