import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as communities from "@/lib/community/communities";
import * as policy from "@/lib/profile/voice-policy";

async function main() {
  const account = { status: "active", disabledAt: null, userId: "reader", email: "person@example.org" };
  assert.equal(policy.publicVoiceAccount(account), true);
  for (const change of [{ email: "smoke@example.org" }, { email: "demo@example.com" }, { userId: null },
    { userId: "user_guest_browse" }, { emailVerificationStatus: "unverified" }, { status: "suspended" }, { disabledAt: new Date() }]) {
    assert.equal(policy.publicVoiceAccount({ ...account, ...change }), false);
  }
  const visible = policy.visibleVoice("reno");
  assert.equal(visible.isAnonymousPublic, false);
  assert.equal(visible.userTags.some.value, policy.voiceTag("reno"));
  assert(!("primaryCommunityId" in visible));
  assert(!("OR" in visible));
  const post = policy.voicePostFilter("reno", ["hidden"]);
  assert.equal(post.status, "PUBLISHED");
  assert.equal(post.promotedLabel, null);
  assert.deepEqual(post.id.notIn, ["hidden"]);
  assert.deepEqual(post.factualClaimFlags, { none: {} });
  assert(!post.jurisdiction.name.in.includes("Las Vegas"));

  type Action = (values: FormData) => Promise<void>;
  let viewer: { accountId: string; profileId: string } | null = null;
  let isPublic = true;
  let active = true;
  let taggedHere = true;
  let actorActive = true;
  const visibility: Record<string, boolean> = {};
  const followed = new Set<string>();
  const tagged = new Set<string>();
  const tx = {
    identityAccount: { findUnique: async ({ where }: { where: { id?: string } }) =>
      where.id === "session" ? { ...account, status: actorActive ? "active" : "disabled" } :
        { ...account, id: "other-account", userId: "other", status: active ? "active" : "disabled" } },
    user: { findFirst: async ({ where }: { where: { userTags?: unknown } }) =>
      isPublic && (!where.userTags || taggedHere) ? { id: "other" } : null },
    follow: {
      upsert: ({ create }: { create: { followerUserId: string; followingUserId: string } }) =>
        followed.add(create.followerUserId + "/" + create.followingUserId),
      deleteMany: ({ where }: { where: { followerUserId: string; followingUserId: string } }) =>
        followed.delete(where.followerUserId + "/" + where.followingUserId),
    },
    userTag: {
      upsert: ({ create }: { create: { userId: string } }) => tagged.add(create.userId),
      deleteMany: ({ where }: { where: { userId: string } }) => tagged.delete(where.userId),
    },
  };
  const stubs: Record<string, unknown> = {
    "next/navigation": { redirect: (destination: string) => { throw new Error(destination); } },
    "next/cache": { revalidatePath: () => undefined },
    "@/lib/profile/local-voices": { getVoiceViewer: async () => viewer, voiceAccountFields: {} },
    "@/lib/profile/voice-policy": policy,
    "@/lib/profile/visibility": { getVisibilityOverrides: async () => visibility },
    "@/lib/community/communities": communities,
    "@/lib/prisma": { prisma: { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } },
  };
  const code = ts.transpileModule(readFileSync("app/voices/actions.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const actions = {} as Record<string, Action>;
  vm.runInNewContext(code, { exports: actions, require: (request: string) => stubs[request] });
  function submit(intent: string, target = "other", view = "all", place = "reno") {
    const form = new FormData();
    form.set("target", target);
    form.set("userId", "impersonator");
    if (place) form.set("community", place);
    form.set("view", view);
    form.set("intent", intent);
    return (["list", "remove"].includes(intent) ? actions.setVoiceCommunity : actions.changeVoiceFollow)(form);
  }
  await assert.rejects(submit("follow"), /auth/);
  await assert.rejects(submit("list"), /auth/);
  viewer = { accountId: "session", profileId: "reader" };
  for (const self of ["reader", "session"]) await assert.rejects(submit("follow", self), /unavailable/);
  isPublic = false;
  await assert.rejects(submit("follow"), /unavailable/);
  await assert.rejects(submit("list"), /unavailable/);
  isPublic = true;
  active = false;
  await assert.rejects(submit("follow"), /unavailable/);
  assert.equal(followed.size + tagged.size, 0);
  active = true;
  await assert.rejects(submit("list"), /listed/);
  assert.deepEqual([...tagged], ["reader"]);
  await assert.rejects(submit("follow"), /followed/);
  await assert.rejects(submit("follow"), /followed/);
  assert.deepEqual([...followed], ["reader/other"]);
  isPublic = false;
  await assert.rejects(submit("unfollow"), /removed/);
  await assert.rejects(submit("remove"), /cleared/);
  assert.equal(followed.size + tagged.size, 0);
  await assert.rejects(submit("follow", "other", "profile"), /unavailable/);
  isPublic = true;
  taggedHere = false;
  await assert.rejects(submit("follow"), /unavailable/);
  await assert.rejects(submit("follow", "reader", "profile"), /unavailable/);
  await assert.rejects(submit("follow", "session", "profile"), /unavailable/);
  actorActive = false;
  await assert.rejects(submit("follow", "other", "profile"), /unavailable/);
  actorActive = true;
  for (const id of ["other-account", "other"]) {
    visibility[id] = false;
    await assert.rejects(submit("follow", "other", "profile"), /unavailable/);
    delete visibility[id];
  }
  assert.equal(followed.size, 0);
  await assert.rejects(submit("follow", "other", "profile", ""), /\/citizens\/other\?change=followed/);
  assert.deepEqual([...followed], ["reader/other"]);
  active = false;
  await assert.rejects(submit("unfollow", "other", "following"), /\/voices\?communityId=reno&view=following&change=removed/);
  assert.equal(followed.size, 0);
  active = true;
  await assert.rejects(submit("follow", "other", "profile"), /\/citizens\/other\?from=voices&communityId=reno&change=followed/);
  await assert.rejects(submit("unfollow", "other", "profile", ""), /\/citizens\/other\?change=removed/);
  assert.equal(followed.size, 0);
  await testFollowing();
  console.log("Voices opt-in, public records, session and durable follow checks passed.");
}

// The reader is server-only. Run it against closed in-memory adapters so this
// test cannot touch a real session, database, forum or external service.
async function testFollowing() {
  type Module = typeof import("../lib/profile/local-voices");
  const ids = ["reader", "local", "away", "untagged", "private", "hidden", "disabled", "inactive", "operator", "missing", "unfollowed"];
  const account = (id: string) => ({ id: id + "-account", userId: id, status: id === "inactive" ? "disabled" : "active",
    email: id === "operator" ? "operator@directdemocracy.local" : "person@example.org", disabledAt: id === "disabled" ? new Date() : null });
  let signedIn = true;
  let failed = false;
  let withError = false;
  const calls: { ids: string[]; place?: string }[] = [];
  const db = {
    user: {
      findUnique: async () => ({ isAnonymousPublic: false, role: "citizen", userTags: [] }),
      findMany: async ({ where }: { where: ReturnType<typeof policy.visibleVoice> & { id?: { in: string[] } } }) => {
        assert.equal(where.isAnonymousPublic, false);
        assert.equal(where.role.in.join(","), "citizen,trustedCitizen,verified_resident");
        if (where.id) {
          assert.equal(where.userTags, undefined);
          assert(!where.id.in.includes("reader") && !where.id.in.includes("unfollowed"));
        } else {
          assert.equal(where.userTags.some.value, policy.voiceTag("reno"));
        }
        return (where.id?.in ?? ["local", "unfollowed"]).filter(id => id !== "private").map(id =>
          ({ id, username: id, name: id, profileContent: { localIssues: ["Transit"] } }));
      },
    },
    identityAccount: { findMany: async () => ids.filter(id => id !== "missing").map(account) },
    follow: {
      findMany: async ({ where }: { where: { followerUserId: string } }) => {
        assert.equal(where.followerUserId, "reader");
        if (failed) throw new Error("offline");
        return ids.filter(id => id !== "unfollowed").map(followingUserId => ({ followingUserId }));
      },
      groupBy: async () => [{ followingUserId: "local", _count: { _all: 4 } }],
      count: async () => 4,
      findUnique: async ({ where }: { where: { followerUserId_followingUserId: { followerUserId: string; followingUserId: string } } }) => {
        const pair = where.followerUserId_followingUserId;
        return pair.followerUserId === "reader" && pair.followingUserId === "local" ? { id: "relation" } : null;
      },
    },
  };
  const stubs: Record<string, unknown> = {
    "server-only": {}, react: { cache: (fn: unknown) => fn }, "next/headers": { cookies: () => ({ get: () => undefined }) },
    "@/lib/admin-preview/context": { getActivePreviewContext: async () => null },
    "@/lib/auth/constants": {}, "@/lib/auth/session": { isGuestUserId: () => false },
    "@/lib/identity/session-tokens": { sessionHasRecentMfa: () => false },
    "@/lib/identity/durable-sessions": { resolveDurableSession: async () => signedIn ? { account: account("reader") } : null },
    "@/lib/prisma": { prisma: db }, "@/lib/profile/voice-policy": policy,
    "@/lib/profile/visibility": { getVisibilityOverrides: async () => ({ "hidden-account": false }) },
    "@/lib/civic/activity": { civicActivity: async (people: { id: string; accountId: string }[], place?: string) => {
      calls.push({ ids: people.map(p => p.id), place });
      assert(people.every(p => p.accountId === p.id + "-account"));
      if (withError) throw new Error("offline");
      const items = ["local", "disabled", "away", "private", "unfollowed"].map((profileId, i) => ({
        profileId, title: "Discussion", text: "Comment", href: "/discussions#reply-" + i, kind: "Comment",
        date: new Date(Date.UTC(2026, 3, i + 1)).toISOString(),
      }));
      return { items: [...items, { ...items[0], href: "//example.com" }], partial: false };
    } },
  };
  const code = ts.transpileModule(readFileSync("lib/profile/local-voices.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = {} as Module;
  vm.runInNewContext(code, { exports: mod, require: (id: string) => { assert(id in stubs); return stubs[id]; } });
  assert.equal((await mod.getVoiceFollowState("local")).following, true);
  assert.equal((await mod.getVoiceFollowState("reader")).enabled, false);
  assert.equal((await mod.getVoiceFollowState("unfollowed")).following, false);
  const local = await mod.readLocalVoices("reno", false, false);
  assert.equal(calls[0].place, "reno");
  assert.equal(local.voices.length, 2);
  assert.equal(local.voices.find(v => v.id === "local")?.followers, 4);
  assert.equal(local.voices.find(v => v.id === "local")?.activity[0].kind, "Comment");
  const all = await mod.readLocalVoices("reno", true, false);
  assert.equal(calls[1].place, undefined);
  assert.equal(calls[1].ids.join(","), "local,away,untagged");
  assert.equal(all.feed.map(row => row.profileId).join(","), "away,local");
  assert.equal(all.voices.map(row => row.id).join(","), "local,away,untagged");
  assert.ok(all.voices.every(v => v.following && !v.own));
  withError = true;
  const partial = await mod.readLocalVoices("reno", true, false);
  assert.ok(partial.partial && !partial.feed.length && partial.voices.length === 3);
  failed = true;
  assert.equal((await mod.readLocalVoices("reno", true, false)).enabled, false);
  signedIn = false;
  assert.equal((await mod.readLocalVoices("reno", true, false)).voices.length, 0);
  assert.equal(calls.length, 3);
}
void main();
