"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCommunityById } from "@/lib/community/communities";
import { emptyBoard, ForumError } from "@/lib/participation/forum";
import { participationMember } from "@/lib/participation/member";
import { changeCollection } from "@/lib/participation/storage";
import { catalog, groupInbox, inboxRevision } from "./inbox";
import { liveCampaignRecords } from "./campaign-records";
import { applyGroupUpdate } from "./updates";

function refresh() {
  revalidatePath("/groups");
  revalidatePath("/notifications");
}
const code = (error:unknown) => error instanceof ForumError ? error.message : "failed";
export async function organize(form:FormData) {
  const place = getCommunityById(String(form.get("communityId")));
  const group = String(form.get("group") ?? "");
  const action = form.get("action");
  if (!place || !/^[a-f0-9-]{36}$/.test(group)) redirect("/groups?status=invalid");
  const params = new URLSearchParams({communityId:place.id});
  if (form.get("from") !== "moderation") params.set("group",group);
  let status:string;
  try {
    const viewer=await participationMember();
    if (!viewer) throw new ForumError("signin");
    const sources = ["draft","publish","read","read-all"].includes(String(action)) ? (await catalog(place.id)).items : [];
    const result = await changeCollection("forum-"+place.id,emptyBoard,async board=>{
      const need = (action==="read" || action==="read-all") &&
        board.groups.find(g=>g.id===group)?.campaigns?.some(c=>c.meeting||c.issueId);
      const now = Date.now();
      const records = need ? await liveCampaignRecords(place.id,now) : undefined;
      return applyGroupUpdate(board,viewer,form,place.id,sources,now,records);
    });
    status=result.status;
    refresh();
  } catch (error) { status=code(error); }
  params.set("alert",status);
  redirect("/groups?"+params.toString()+"#alert-result");
}

export async function readGroupInbox(form:FormData) {
  let status = "read";
  try {
    const { member, alerts } = await groupInbox();
    if (!member) throw new ForumError("signin");
    const single=form.get("item");
    const targets=alerts.filter(a=>!a.item.read && (!single ||
      (single === a.item.id && a.membership.communityId === form.get("communityId"))));
    if (!targets.length || (!single && form.get("revision") !== inboxRevision(alerts))) throw new ForumError("stale");
    const byPlace = new Map<string,Map<string,Set<string>>>();
    for (const {item,membership,also} of targets) {
      const groups=byPlace.get(membership.communityId) ?? new Map<string,Set<string>>();
      for (const m of [membership,...also]) {
        if (!m.view.updates.some(u=>u.id===item.id && u.notify && !u.read)) continue;
        const ids=groups.get(m.group) ?? new Set<string>();
        ids.add(item.id);
        groups.set(m.group,ids);
      }
      byPlace.set(membership.communityId,groups);
    }
    for (const [place,groups] of byPlace) {
      const {items}=await catalog(place);
      await changeCollection("forum-"+place,emptyBoard,async board=>{
        const need = board.groups.some(g=>groups.has(g.id) && g.campaigns?.some(c=>c.meeting||c.issueId));
        const now = Date.now();
        const records = need ? await liveCampaignRecords(place,now) : undefined;
        for(const [group,ids] of groups) {
          const fields=new FormData();
          fields.set("action","read-all");
          fields.set("group",group);
          for (const target of ids) fields.append("target",target);
          applyGroupUpdate(board,member,fields,place,items,now,records);
        }
      });
    }
  } catch (error) { status=code(error); }
  refresh();
  redirect("/notifications?groupStatus="+encodeURIComponent(status)+"#group-updates");
}
