"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCommunityById } from "@/lib/community/communities";
import { ForumError, emptyBoard } from "@/lib/participation/forum";
import { participationMember } from "@/lib/participation/member";
import { changeCollection } from "@/lib/participation/storage";
import { liveCampaignRecords } from "./campaign-records";
import { localIssue } from "../participation/issue";
import { applyCampaign } from "./campaigns";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Re-read membership and the public record on every mutation. The browser
// supplies a choice of ID, never the audience, the totals or a destination.
export async function changeCampaign(form: FormData) {
  const place = getCommunityById(String(form.get("communityId") ?? ""));
  const group = String(form.get("group") ?? "");
  if (!place || !uuid.test(group)) redirect("/groups?status=invalid");
  const action = form.get("action");
  const moderation = action === "remove";
  const query = new URLSearchParams({communityId:place.id});
  if (!moderation) query.set("group", group);
  const issue = action === "create" && localIssue(form.get("issue"), place.id);
  if (issue) query.set("issue",issue.id);
  let campaign = String(form.get("campaign") ?? "");
  let result = "saved";
  try {
    const member = await participationMember();
    if (!member) throw new ForumError("signin");
    if (action === "meeting") {
      const choice = String(form.get("slot") ?? "");
      const match = /^(event-[a-f0-9]{64})@(\d{4}-\d{2}-\d{2})$/.exec(choice);
      if (!match && choice !== "detach") throw new ForumError("invalid");
      form.set("meeting",match?.[1] ?? "");
      form.set("meetingDate",match?.[2] ?? "");
    }
    const change = await changeCollection("forum-"+place.id, emptyBoard, async board => {
      const now = Date.now();
      const records = await liveCampaignRecords(place.id, now);
      return applyCampaign(board, member, form, records, now, place.id);
    });
    campaign = change.campaign;
    // No participation choices or member details in the redirect URL.
    if (action === "create") result = "created";
    if (moderation) result = "removed";
    revalidatePath("/groups");
    revalidatePath("/notifications");
    revalidatePath("/issues/tracker/[id]/organize", "page");
  } catch (error) {
    result = error instanceof ForumError ? error.message : "failed";
    if (action === "create") campaign = "new";
  }
  if (!moderation && (campaign === "new" || uuid.test(campaign))) query.set("campaign",campaign);
  query.set("result",result);
  redirect("/groups?"+query+"#campaign-result");
}
