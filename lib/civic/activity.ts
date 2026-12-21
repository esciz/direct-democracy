import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCommunityById, getCommunityByJurisdictionName } from "@/lib/community/communities";
import { voiceJurisdictions } from "@/lib/profile/voice-policy";
import { getReportedTargetIdsForUser } from "@/lib/server/content-reports";
import { forumKeys, readCollection } from "@/lib/participation/storage";
import { emptyBoard, square } from "@/lib/participation/forum";
import { publishedQuestions } from "@/lib/news/public";
import { participationMember, publicNames } from "@/lib/participation/member";
import { publicVideoWork } from "@/lib/debates/video/store";
import { readAnnouncements } from "@/lib/candidates/announcement-store";
import { publicDiscussions, announcementPromises, announcementStatement, orderedWork, type CivicItem } from "./project";
export type { CivicItem } from "./project";

const forum = cache((id: string) => readCollection("forum-" + id, emptyBoard));
const places = cache(forumKeys);
type Person = { id: string; accountId: string };

async function discussionWork(names: Map<string, string>, communityId?: string) {
  const results: CivicItem[] = [];
  let partial = false;
  const areas = communityId ? [communityId] : await places();
  for (let i = 0; i < areas.length; i += 5) {
    await Promise.all(areas.slice(i, i + 5).map(async id => {
      const place = getCommunityById(id);
      if (!place) return;
      try {
        const board = await forum(id);
        const published = board.replies.some(r => r.topic !== square && names.has(r.author))
          ? await publishedQuestions(place.id) : [];
        results.push(...publicDiscussions(board, place, names, published));
      } catch { partial = true; }
    }));
  }
  return { items: results, partial };
}

async function published(ids: string[], communityId?: string): Promise<CivicItem[]> {
  const viewer = await participationMember();
  const reported = viewer ? await getReportedTargetIdsForUser(viewer.accountId, "post") : new Set<string>();
  const scope = communityId ? { jurisdiction: { name: { in: voiceJurisdictions(communityId) } } } : {};
  const entries = await prisma.user.findMany({
    where: { id: { in: ids }, isAnonymousPublic: false },
    select: {
      id: true,
      posts: { where: { ...scope, status: "PUBLISHED", promotedLabel: null, factualClaimFlags: { none: {} }, id: { notIn: [...reported] } },
        select: { id: true, title: true, content: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      petitionsCreated: { where: { ...scope, organizationId: null, status: { in: ["ACTIVE","ELIGIBLE_FOR_COSPONSORSHIP","CLOSED"] } },
        select: { id: true, title: true, createdAt: true }, orderBy: { createdAt: "desc" } },
    },
  });
  return entries.flatMap(e => [
    ...e.posts.map(p => ({ kind: "Post" as const, postId: p.id, profileId: e.id, title: p.title?.trim() || "Public post",
      text: p.content, href: "/posts/" + encodeURIComponent(p.id), date: p.createdAt.toISOString() })),
    ...e.petitionsCreated.map(p => ({ kind: "Petition" as const, profileId: e.id, title: p.title, text: "",
      href: "/petitions/" + encodeURIComponent(p.id), date: p.createdAt.toISOString() })),
  ]);
}

// Request-scoped reads from the source of each contribution. Never index a
// private vote, a follow list, a membership, draft, cookie post or review sample.
export async function civicActivity(people: Person[], communityId?: string) {
  if (!people.length) return { items: [] as CivicItem[], partial: false };
  const names = await publicNames(people.map(p => p.id));
  const active = people.filter(p => names.has(p.id));
  if (!active.length) return { items: [] as CivicItem[], partial: true };
  const profiles = new Map(active.map(p => [p.accountId, p.id]));
  const work: Promise<CivicItem[]>[] = [
    published([...names.keys()], communityId),
    readAnnouncements().then(rows => rows.flatMap(row => {
      const author = names.get(row.profileId);
      const place = getCommunityByJurisdictionName(row.jurisdiction);
      if (!author || profiles.get(row.accountId) !== row.profileId || (communityId && place?.id !== communityId)) return [];
      const statement = announcementStatement(row, author);
      return [{ kind: "Announcement" as const, profileId: row.profileId, title: "Intent to run · " + row.office,
        text: row.statement, href: statement.href, statement, promises: announcementPromises(row, author), date: row.revision, communityId: place?.id }];
    })),
  ];
  if (!communityId) work.push(publicVideoWork(profiles, names));
  const [conversations, other] = await Promise.all([
    discussionWork(names, communityId).catch(() => ({ items: [] as CivicItem[], partial: true })),
    Promise.allSettled(work),
  ]);
  return {
    items: orderedWork([...conversations.items, ...other.flatMap(r => r.status === "fulfilled" ? r.value : [])]),
    partial: conversations.partial || other.some(r => r.status === "rejected"),
  };
}
