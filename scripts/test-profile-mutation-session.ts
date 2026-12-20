import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import type { UserProfileContentSummary } from "../types/domain";

type ProfileAction = (formData: FormData) => Promise<never>;
type ProfileActions = Record<"togglePublicCitizenVisibility" | "updateProfileDetails" | "toggleBookmarkedScope", ProfileAction>;
type SessionUser = { id: string; role?: string; profileUserId?: string | null };
type VisibilityUpdate = {
  where: { id: string; role: { in: string[] } };
  data: { isAnonymousPublic: boolean };
};

class RedirectSignal extends Error {
  constructor(readonly destination: string) { super(`redirect:${destination}`); }
}

function profile(userId: string): UserProfileContentSummary {
  return {
    userId,
    profileImageUrl: "",
    bannerImageUrl: "",
    profileTheme: "classic",
    primaryCommunityId: userId === "user_demo_a" ? "carson-city" : "reno",
    localIssues: [{ value: "Housing", isCustom: false }],
    stateIssues: [],
    nationalIssues: [],
    favoriteSpots: [],
    groupTags: [],
    background: { profession: "", experience: "", professionPublic: false, experiencePublic: false, politicalAffiliation: "", politicalAffiliationPublic: false },
    identityTags: [],
    externalLinks: [],
    recentVotesPublic: false,
    bookmarkedScopes: ["local"],
  };
}

function loadIsolatedActions() {
  const sourcePath = path.resolve("lib/profile/actions.ts");
  const compiled = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    fileName: sourcePath,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  let session: SessionUser | null = null;
  const calls: string[] = [];
  const profiles = new Map(["user_demo_a", "user_demo_b"].map((id) => [id, profile(id)]));
  const visibility = {
    result: 1 as number | "error",
    overrides: {} as Record<string, boolean>,
    writes: [] as VisibilityUpdate[],
  };
  const blockedModules = new Set([
    "@/lib/community/communities",
    "@/lib/issues/utils",
    "@/lib/profile/external-links",
    "@/lib/profile/media-storage",
  ]);
  function forbidden(label: string): never {
    calls.push(`forbidden:${label}`);
    throw new Error(`Unexpected dependency access: ${label}`);
  }
  const stubs: Record<string, object> = {
    "next/navigation": {
      redirect(destination: string): never {
        calls.push(`redirect:${destination}`);
        throw new RedirectSignal(destination);
      },
    },
    "@/lib/server/auth-session": {
      getCurrentSessionUser: async () => { calls.push("session:read"); return session; },
      getCurrentUser: () => forbidden("guest-fallback authentication"),
    },
    "@/lib/auth/constants": { DEV_ONLY_AUTH_ENABLED: true },
    "@/lib/auth/mock-users": { getSeedUserById: (id: string) => profiles.get(id) },
    "@/lib/auth/session": { isGuestUser: (user: SessionUser) => user.id === "user_guest_browse" },
    "@/lib/prisma": {
      prisma: { user: { updateMany: async (update: VisibilityUpdate) => {
        calls.push("visibility:write");
        visibility.writes.push(structuredClone(update));
        if (visibility.result === "error") throw new Error("Simulated database outage");
        return { count: visibility.result };
      } } },
    },
    "@/lib/profile/visibility": {
      getVisibilityOverrides: async () => {
        calls.push("cookie:read");
        return { ...visibility.overrides };
      },
      setVisibilityOverrides: async (overrides: Record<string, boolean>) => {
        calls.push("cookie:write");
        visibility.overrides = { ...overrides };
      },
    },
    "@/lib/profile/details": new Proxy({
      getOwnerProfileContent: async (user: SessionUser) => {
        const userId = user.id;
        calls.push(`profile:read:${userId}`);
        assert.ok(session, "Profile reads require an authenticated session");
        assert.equal(userId, session.id, "Read the active profile, not an ID submitted by the browser");
        const current = profiles.get(userId);
        assert.ok(current);
        return structuredClone(current);
      },
      updateUserProfileContent: async (userId: string, content: Omit<UserProfileContentSummary, "userId">) => {
        calls.push(`profile:write:${userId}`);
        assert.ok(session, "Profile mutations require an authenticated session");
        assert.equal(userId, session.id, "Write only the current session's profile");
        profiles.set(userId, { ...structuredClone(content), userId });
      },
    }, {
      get(target, property) {
        if (property in target) return Reflect.get(target, property);
        return forbidden(`profile/details.${String(property)}`);
      },
    }),
  };
  const module = { exports: {} as ProfileActions };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    require(request: string) {
      if (request in stubs) return stubs[request];
      if (blockedModules.has(request)) {
        return new Proxy({}, { get(_target, property) { return forbidden(`${request}.${String(property)}`); } });
      }
      throw new Error(`Unstubbed import: ${request}`);
    },
    URL,
  }, { filename: sourcePath });
  return {
    actions: module.exports,
    calls,
    profiles,
    visibility,
    selectSession(user: SessionUser | null) { session = user; calls.length = 0; },
  };
}

async function expectRedirect(action: ProfileAction, formData: FormData, destination: string) {
  await assert.rejects(action(formData), (error: unknown) => error instanceof RedirectSignal && error.destination === destination);
}

async function testVisibility() {
  const { actions, visibility, calls, selectSession } = loadIsolatedActions();
  const owner = { id: "identity_a", profileUserId: "linked_a", role: "citizen" };
  const form = new FormData();
  form.set("userId", "linked_b");
  form.set("nextVisible", "false");
  const toggle = actions.togglePublicCitizenVisibility;

  selectSession({ id: "user_guest_browse", role: "citizen" });
  await expectRedirect(toggle, form, "/auth");
  await expectRedirect(actions.updateProfileDetails, form, "/auth");
  selectSession({ ...owner, profileUserId: null });
  await expectRedirect(toggle, form, "/profile?visibility=unlinked");
  await expectRedirect(actions.updateProfileDetails, form, "/profile?details=unlinked");
  selectSession({ ...owner, role: "official" });
  await expectRedirect(toggle, form, "/profile");
  selectSession(owner);
  await expectRedirect(toggle, new FormData(), "/profile");
  assert.equal(visibility.writes.length, 0);
  assert.deepEqual(visibility.overrides, {});

  const original = { identity_a: true, linked_a: true, user_demo_b: false };
  visibility.overrides = { ...original };
  for (const result of [0, "error", 2] as const) {
    visibility.result = result;
    selectSession(owner);
    await expectRedirect(toggle, form, "/profile?visibility=failed");
    assert.deepEqual(calls, ["session:read", "visibility:write", "redirect:/profile?visibility=failed"]);
    assert.deepEqual(visibility.overrides, original, "A failed privacy change must not be simulated in the browser");
  }
  visibility.result = 1;
  selectSession(owner);
  await expectRedirect(toggle, form, "/profile?visibility=updated");
  assert.deepEqual(visibility.writes.at(-1), {
    where: { id: "linked_a", role: { in: ["citizen", "trustedCitizen", "verified_resident"] } },
    data: { isAnonymousPublic: true },
  });
  assert.deepEqual(calls, ["session:read", "visibility:write", "cookie:read", "cookie:write", "redirect:/profile?visibility=updated"]);
  assert.deepEqual(visibility.overrides, { user_demo_b: false });

  form.set("nextVisible", "true");
  selectSession({ ...owner, role: "trustedCitizen" });
  await expectRedirect(toggle, form, "/profile?visibility=updated");
  assert.equal(visibility.writes.at(-1)?.data.isAnonymousPublic, false);
  assert.deepEqual(visibility.overrides, { user_demo_b: false });
  selectSession({ id: "user_demo_a", role: "citizen" });
  await expectRedirect(toggle, form, "/profile?visibility=demo");
  assert.deepEqual(calls, ["session:read", "cookie:read", "cookie:write", "redirect:/profile?visibility=demo"]);
  assert.deepEqual(visibility.overrides, { user_demo_b: false, user_demo_a: true });
}

async function main() {
  await testVisibility();
  const fixture = loadIsolatedActions();
  const originalProfiles = structuredClone(fixture.profiles);
  for (const actionName of ["togglePublicCitizenVisibility", "updateProfileDetails", "toggleBookmarkedScope"] as const) {
    fixture.selectSession(null);
    const unreadableForm = {
      get() { throw new Error(`${actionName} read form data before rejecting an anonymous request`); },
    } as unknown as FormData;
    await expectRedirect(fixture.actions[actionName], unreadableForm, "/auth");
    assert.deepEqual(fixture.calls, ["session:read", "redirect:/auth"], `${actionName} must stop before reads, uploads, cookies, or database mutations`);
    assert.deepEqual(fixture.profiles, originalProfiles);
  }

  async function bookmarkAs(userId: string, scope: string, returnPath = "/my-community") {
    fixture.selectSession({ id: userId });
    const form = new FormData();
    form.set("scope", scope);
    form.set("returnPath", returnPath);
    form.set("userId", userId === "user_demo_a" ? "user_demo_b" : "user_demo_a");
    await expectRedirect(fixture.actions.toggleBookmarkedScope, form, `${returnPath}${returnPath.includes("?") ? "&" : "?"}community=bookmarked`);
    assert.deepEqual(fixture.calls, ["session:read", `profile:read:${userId}`, `profile:write:${userId}`, `redirect:${returnPath}${returnPath.includes("?") ? "&" : "?"}community=bookmarked`]);
  }

  await bookmarkAs("user_demo_a", "state");
  assert.deepEqual(fixture.profiles.get("user_demo_a"), { ...originalProfiles.get("user_demo_a"), bookmarkedScopes: ["local", "state"] });
  assert.deepEqual(fixture.profiles.get("user_demo_b"), originalProfiles.get("user_demo_b"));
  await bookmarkAs("user_demo_b", "national", "/my-community?communityId=reno");
  assert.deepEqual(fixture.profiles.get("user_demo_b"), { ...originalProfiles.get("user_demo_b"), bookmarkedScopes: ["local", "national"] });
  assert.deepEqual(fixture.profiles.get("user_demo_a")?.bookmarkedScopes, ["local", "state"]);
  await bookmarkAs("user_demo_a", "state");
  assert.deepEqual(fixture.profiles.get("user_demo_a"), originalProfiles.get("user_demo_a"), "Switching back must update the original demo profile only");
  assert.deepEqual(fixture.profiles.get("user_demo_b")?.bookmarkedScopes, ["local", "national"]);
  console.log("Profile visibility, failed writes, anonymous access and bookmark isolation passed with in-memory dependencies.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
