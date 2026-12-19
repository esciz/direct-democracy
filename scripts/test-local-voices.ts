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
    { status: "suspended" }, { disabledAt: new Date() }]) {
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
  const followed = new Set<string>();
  const tagged = new Set<string>();
  const tx = {
    identityAccount: { findUnique: async ({ where }: { where: { id?: string } }) =>
      where.id === "session" ? account : { ...account, userId: "other", status: active ? "active" : "disabled" } },
    user: { findFirst: async () => isPublic ? { id: "other" } : null },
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
    "@/lib/community/communities": communities,
    "@/lib/prisma": { prisma: { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } },
  };
  const code = ts.transpileModule(readFileSync("app/voices/actions.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const actions = {} as Record<string, Action>;
  vm.runInNewContext(code, { exports: actions, require: (request: string) => stubs[request] });
  function submit(intent: string, target = "other") {
    const form = new FormData();
    form.set("target", target);
    form.set("userId", "impersonator");
    form.set("community", "reno");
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
  console.log("Voices opt-in, public records, session and durable follow checks passed.");
}
void main();
