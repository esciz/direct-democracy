import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { isGuestUserId } from "@/lib/auth/session";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { prisma } from "@/lib/prisma";
import { publicVoiceAccount, visibleVoice, voiceJurisdictions, voicePostFilter, voiceTagId } from "@/lib/profile/voice-policy";
import { getVisibilityOverrides } from "@/lib/profile/visibility";
import { getReportedTargetIdsForUser } from "@/lib/server/content-reports";

export const voiceAccountFields = { id: true, userId: true, status: true, disabledAt: true, email: true } as const;

// An identity account and a public resident profile may have different IDs.
// Only an authenticated durable session may modify the Follow relation.
export const getVoiceViewer = cache(async () => {
  const jar = await cookies();
  if (await getActivePreviewContext()) return null;
  const session = await resolveDurableSession(jar.get(MOCK_AUTH_COOKIE)?.value);
  const account = session?.account;
  if (!account?.userId || !publicVoiceAccount(account) || isGuestUserId(account.id) || isGuestUserId(account.userId)) return null;
  return { accountId: account.id, profileId: account.userId };
});

type Activity = { kind: "Post" | "Petition"; id: string; text: string; date: Date };

export async function readLocalVoices(communityId: string, followingOnly: boolean, compact: boolean) {
  const viewer = await getVoiceViewer();
  const [visibility, reported, following, self] = await Promise.all([
    getVisibilityOverrides(),
    viewer ? getReportedTargetIdsForUser(viewer.accountId, "post") : Promise.resolve(new Set<string>()),
    viewer ? prisma.follow.findMany({
      where: { followerUserId: viewer.profileId },
      select: { followingUserId: true },
    }).catch(() => null) : [],
    viewer && !compact ? prisma.user.findUnique({
      where: { id: viewer.profileId },
      select: { isAnonymousPublic: true, role: true, userTags: { where: { id: voiceTagId(viewer.profileId) }, select: { value: true } } },
    }).catch(() => null) : null,
  ]);
  const followed = new Set(following?.map((row) => row.followingUserId));
  const enabled = Boolean(viewer && following);
  if (followingOnly && !followed.size) return { viewer, self, enabled, voices: [] };
  const candidates = await prisma.user.findMany({
    where: {
      ...visibleVoice(communityId),
      ...(followingOnly ? { id: { in: [...followed] } } : {}),
    },
    select: {
      id: true, name: true, username: true,
      profileContent: { select: { localIssues: true } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 120,
  });
  if (!candidates.length) return { viewer, self, enabled, voices: [] };

  const accounts = await prisma.identityAccount.findMany({
    where: { userId: { in: candidates.map((person) => person.id) }, status: "active", disabledAt: null },
    select: voiceAccountFields,
  });
  const active = new Set(accounts.filter((a) => publicVoiceAccount(a) && visibility[a.id] !== false).map((a) => a.userId));
  const people = candidates.filter((person) => active.has(person.id) && visibility[person.id] !== false);
  const ids = people.map((person) => person.id);
  if (!ids.length) return { viewer, self, enabled, voices: [] };

  // Browser preview posts can be edited locally and must never be attributed to a neighbor.
  const [entries, totals] = await Promise.all([
    prisma.user.findMany({
      where: { ...visibleVoice(communityId), id: { in: ids } },
      select: {
        id: true,
        posts: {
          where: voicePostFilter(communityId, [...reported]),
          orderBy: { createdAt: "desc" }, take: 3,
          select: { id: true, title: true, content: true, createdAt: true },
        },
        petitionsCreated: {
          where: {
            status: { in: ["ACTIVE", "ELIGIBLE_FOR_COSPONSORSHIP", "CLOSED"] },
            organizationId: null, jurisdiction: { name: { in: voiceJurisdictions(communityId) } },
          },
          orderBy: { createdAt: "desc" }, take: 3,
          select: { id: true, title: true, createdAt: true },
        },
      },
    }).catch(() => null),
    prisma.follow.groupBy({
      by: ["followingUserId"], where: { followingUserId: { in: ids } }, _count: { _all: true },
    }).catch(() => null),
  ]);
  const audience = new Map(totals?.map((row) => [row.followingUserId, row._count._all]));
  const work = new Map(entries?.map((row) => [row.id, row]));
  const voices = people.map((person) => {
    const records = work.get(person.id);
    const activity: Activity[] = [
      ...(records?.posts ?? []).map((row) => ({
        kind: "Post" as const, id: row.id, text: row.title?.trim() || row.content.trim(), date: row.createdAt,
      })),
      ...(records?.petitionsCreated ?? []).map((row) => ({
        kind: "Petition" as const, id: row.id, text: row.title.trim(), date: row.createdAt,
      })),
    ].filter((item) => item.text).sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 3);
    return {
      id: person.id, name: person.name, username: person.username, jurisdiction: "@" + person.username,
      issues: (person.profileContent?.localIssues ?? []).filter(Boolean).slice(0, 3),
      activity, followers: totals ? audience.get(person.id) ?? 0 : null,
      own: person.id === viewer?.profileId, following: followed.has(person.id),
    };
  });
  // First show local work by date, then public profiles by name. No popularity weights.
  voices.sort((a, b) => (b.activity[0]?.date.getTime() ?? 0) - (a.activity[0]?.date.getTime() ?? 0) || a.name.localeCompare(b.name));
  return { viewer, self, enabled, voices: voices.slice(0, compact ? 2 : 24) };
}
