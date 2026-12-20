import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { isGuestUserId } from "@/lib/auth/session";
import { civicActivity, type CivicItem } from "@/lib/civic/activity";
import { sessionHasRecentMfa } from "@/lib/identity/session-tokens";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { prisma } from "@/lib/prisma";
import { publicResident, publicVoiceAccount, visibleVoice, voiceTagId } from "@/lib/profile/voice-policy";
import { getVisibilityOverrides } from "@/lib/profile/visibility";

export const voiceAccountFields = { id: true, userId: true, status: true, disabledAt: true, email: true, emailVerificationStatus: true } as const;

// An identity account and a public resident profile may have different IDs.
// Only an authenticated durable session may modify the Follow relation.
export const getVoiceViewer = cache(async () => {
  const jar = await cookies();
  if (await getActivePreviewContext()) return null;
  const session = await resolveDurableSession(jar.get(MOCK_AUTH_COOKIE)?.value);
  const account = session?.account;
  if (!session || !account?.userId || account.mustChangePassword || account.mfaEnrollmentRequired ||
      (account.mfaEnabled && !sessionHasRecentMfa(session)) || !publicVoiceAccount(account) || isGuestUserId(account.id) || isGuestUserId(account.userId)) return null;
  return { accountId: account.id, profileId: account.userId };
});

// For /citizens after the profile's public access check. The durable Follow
// relation is keyed by User.id. Do not use a viewer cookie or a seeded count.
export const getVoiceFollowState = cache(async (profileId: string) => {
  const viewer = await getVoiceViewer().catch(() => null);
  const own = Boolean(viewer && (viewer.profileId === profileId || viewer.accountId === profileId));
  const [followers, relation] = await Promise.all([
    prisma.follow.count({ where: { followingUserId: profileId } }).catch(() => null),
    viewer && !own ? prisma.follow.findUnique({
      where: { followerUserId_followingUserId: { followerUserId: viewer.profileId, followingUserId: profileId } },
      select: { id: true },
    }).catch(() => undefined) : undefined,
  ]);
  return { own, enabled: relation !== undefined, following: Boolean(relation), followers };
});

export async function readLocalVoices(communityId: string, followingOnly: boolean, compact: boolean) {
  const viewer = await getVoiceViewer();
  const [visibility, following, self] = await Promise.all([
    getVisibilityOverrides(),
    viewer ? prisma.follow.findMany({
      where: { followerUserId: viewer.profileId },
      select: { followingUserId: true },
    }).catch(() => null) : [],
    viewer && !compact && !followingOnly ? prisma.user.findUnique({
      where: { id: viewer.profileId },
      select: { isAnonymousPublic: true, role: true, userTags: { where: { id: voiceTagId(viewer.profileId) }, select: { value: true } } },
    }).catch(() => null) : null,
  ]);
  const followed = new Set(following?.map(row => row.followingUserId));
  if (viewer) {
    followed.delete(viewer.profileId);
    followed.delete(viewer.accountId);
  }
  const enabled = Boolean(viewer && following);
  const empty = { viewer, self, enabled, voices: [], feed: [], partial: false };
  if (followingOnly && !followed.size) return empty;

  // A public tag opts a resident into local discovery. Following is an explicit
  // relationship across places and remains independent of that directory tag.
  const candidates = await prisma.user.findMany({
    where: followingOnly ? { ...publicResident, id: { in: [...followed] } } : visibleVoice(communityId),
    select: {
      id: true, name: true, username: true,
      profileContent: { select: { localIssues: true } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    ...(followingOnly ? {} : { take: 120 }),
  });
  if (!candidates.length) return empty;
  const accounts = await prisma.identityAccount.findMany({
    where: { userId: { in: candidates.map(person => person.id) }, status: "active", disabledAt: null },
    select: voiceAccountFields,
  });
  const active = new Map(accounts.flatMap(a => a.userId && !isGuestUserId(a.userId) && !isGuestUserId(a.id) &&
    publicVoiceAccount(a) && visibility[a.id] !== false && visibility[a.userId] !== false ? [[a.userId, a.id] as const] : []));
  const people = candidates.flatMap(person => {
    const accountId = active.get(person.id);
    if (!accountId || (followingOnly && !followed.has(person.id))) return [];
    return [{ id: person.id, accountId }];
  });
  if (!people.length) return empty;

  // The shared reader performs public-content and report checks. Never join
  // activity by display name, browser previews or a guessed account ID.
  const read = followingOnly ? civicActivity(people) : civicActivity(people, communityId);
  const [activity, totals] = await Promise.all([
    read.catch(() => ({ items: [] as CivicItem[], partial: true })),
    prisma.follow.groupBy({
      by: ["followingUserId"], where: { followingUserId: { in: people.map(person => person.id) } }, _count: { _all: true },
    }).catch(() => null),
  ]);
  const audience = new Map(totals?.map(row => [row.followingUserId, row._count._all]));
  const allowed = new Set(people.map(person => person.id));
  const feed = activity.items.filter(item => allowed.has(item.profileId) && Number.isFinite(Date.parse(item.date)) &&
    /^\/(?![\\/])/.test(item.href)).sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.href.localeCompare(b.href));
  const recent = new Map<string, CivicItem[]>();
  for (const item of feed) {
    const rows = recent.get(item.profileId) ?? [];
    if (rows.length < 3) rows.push(item);
    recent.set(item.profileId, rows);
  }
  const voices = candidates.filter(person => allowed.has(person.id)).map(person => ({
    id: person.id, name: person.name, username: person.username,
    issues: (person.profileContent?.localIssues ?? []).filter(Boolean).slice(0, 3),
    activity: recent.get(person.id) ?? [], followers: totals ? audience.get(person.id) ?? 0 : null,
    own: person.id === viewer?.profileId, following: followed.has(person.id),
  }));
  if (!followingOnly) {
    const latest = (v: typeof voices[number]) => v.activity.length ? Date.parse(v.activity[0].date) : 0;
    voices.sort((a, b) => latest(b) - latest(a) || a.name.localeCompare(b.name));
  }
  return { viewer, self, enabled, voices: followingOnly ? voices : voices.slice(0, compact ? 2 : 24),
    feed: followingOnly ? feed : [], partial: activity.partial };
}

export type Voice = Awaited<ReturnType<typeof readLocalVoices>>["voices"][number];
