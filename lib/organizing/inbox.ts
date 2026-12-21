import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { getCommunityById } from "@/lib/community/communities";
import { type Actor, emptyBoard } from "@/lib/participation/forum";
import { forumKeys, readCollection } from "@/lib/participation/storage";
import { participationMember } from "@/lib/participation/member";
import { liveCampaignRecords } from "./campaign-records";
import { civicEventDay } from "../events/lifecycle";
import { civicSources, type CivicSource } from "./sources";
import { groupUpdates, needsSources, type GroupUpdate, type GroupView } from "./updates";

export type Membership = {
  communityId: string; place: string; group: string; name: string; organization?: string;
  count:number; requests:number; view:GroupView;
  activeCampaigns: number;
};
export const groupPath = (communityId:string, group:string) =>
  "/groups?" + new URLSearchParams({communityId,group});
export const catalog = cache(async (communityId:string) =>
  civicSources(communityId).catch(() => ({ items: [] as CivicSource[], partial:true })));

async function communityInbox(communityId:string, actor:Actor) {
  const place = getCommunityById(communityId);
  if (!place) return { memberships:[],partial:false };
  const board = await readCollection("forum-" + communityId,emptyBoard);
  const groups = board.groups.filter(g => !g.removed && g.members.includes(actor.id));
  const now = Date.now();
  const [{ items, partial }, records] = await Promise.all([
    groups.some(needsSources) ? catalog(communityId) : {items:[],partial:false},
    groups.some(g=>g.campaigns?.some(c=>c.meeting||c.issueId)) ? liveCampaignRecords(communityId,now) : undefined,
  ]);
  const today = civicEventDay(new Date(now))!;
  const memberships: Membership[] = [];
  for (const g of groups) {
    const view = groupUpdates(board,actor,g.id,place.id,items,now,records);
    if (view) memberships.push({
      group:g.id, name:g.name, communityId, place:place.name, count:g.members.length, organization:g.organization,
      activeCampaigns:g.campaigns?.filter(c=>!c.closedAt && (!c.deadline || c.deadline>=today)).length ?? 0,
      requests:view.owner ? g.requests.length : 0, view,
    });
  }
  return { memberships, partial:partial || !!records?.unavailable };
}

export type Alert = { item:GroupUpdate; membership:Membership; also:Membership[] };
export const groupInbox = cache(async () => {
  const member = await participationMember().catch(() => null);
  const memberships: Membership[] = [];
  let partial = false;
  if (member) {
    const areas = await forumKeys().catch(() => { partial = true; return []; });
    // Bound concurrent reads. The board is authoritative on every request,
    // including if a previously joined group was closed or the user left.
    for (let n=0;n<areas.length;n+=5) {
      const result = await Promise.allSettled(areas.slice(n,n+5).map(id=>communityInbox(id,member)));
      for (const row of result) {
        if (row.status === "rejected") { partial=true; continue; }
        memberships.push(...row.value.memberships);
        if (row.value.partial) partial=true;
      }
    }
  }
  memberships.sort((a,b)=>b.view.unread-a.view.unread || a.name.localeCompare(b.name));
  const map = new Map<string, Alert>();
  for (const membership of memberships) for (const item of membership.view.updates) {
    if (!item.notify) continue;
    const key = membership.communityId + ":" + item.id;
    const prior = map.get(key);
    if (prior) {
      // One joint debate can reach a member through either side. Keep the
      // unread version first so the count and the visible action agree.
      if (prior.item.read && !item.read) {
        prior.also.push(prior.membership);
        prior.item=item;
        prior.membership=membership;
      } else prior.also.push(membership);
    } else map.set(key,{item,membership,also:[]});
  }
  const alerts = [...map.values()].sort((a,b)=>Number(a.item.read)-Number(b.item.read) ||
    Number(!!b.item.issueId)-Number(!!a.item.issueId) ||
    (a.item.issueId ? a.item.date.localeCompare(b.item.date) : b.item.date.localeCompare(a.item.date)) ||
    a.item.id.localeCompare(b.item.id));
  const unread=alerts.filter(a=>!a.item.read);
  return {member,memberships,alerts,partial,unread:unread.length};
});

// Mark only the exact unseen items from the rendered inbox. A newly published
// update must remain unread if another tab submits an older list.
export function inboxRevision(alerts:Alert[]) {
  return createHash("sha256").update(JSON.stringify(alerts.filter(a=>!a.item.read).map(a =>
    [a.item.id,a.membership.communityId,[a.membership,...a.also].map(m=>m.group).sort()]))).digest("hex");
}
