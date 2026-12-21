"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCommunityById } from "@/lib/community/communities";
import { publishedQuestions } from "@/lib/news/public";
import { getGroupOrganization } from "@/lib/organizations/store";
import { changeCollection } from "./storage";
import { emptyBoard, ForumError, square, updateBoard } from "./forum";
import { participationMember } from "./member";
import { localIssue } from "./issue";

export async function participate(form: FormData) {
  const place = getCommunityById(String(form.get("communityId")));
  const path = form.get("page") === "groups" ? "/groups" : "/discussions";
  if (!place) redirect(path + "?status=invalid");
  const query = new URLSearchParams({ communityId: place.id });
  const issue = localIssue(form.get("issue"), place.id);
  try {
    const viewer = await participationMember();
    if (!viewer) throw new ForumError("signin");
    const organization = String(form.get("organization") ?? "");
    const listed = organization ? await getGroupOrganization(organization, place.id) : null;
    if (organization && !listed) throw new ForumError("invalid");
    const result = await changeCollection("forum-" + place.id, emptyBoard, async board => {
      const thread = form.get("topic");
      const published = thread && thread !== square && !board.topics.some(t => t.id === thread)
        ? await publishedQuestions(place.id) : [];
      const result = updateBoard(board, viewer, form, listed ?? undefined, place.id, published);
      if (path === "/groups") {
        const selected = result.status === "created" ? board.groups[0] : board.groups.find(g => g.id === form.get("group"));
        if (selected && !selected.removed && selected.members.includes(viewer.id)) {
          query.set("group", selected.id);
          const campaign = selected.campaigns?.find(c => c.id === form.get("campaign"));
          if (campaign && result.status === "joined") query.set("campaign", campaign.id);
        }
      }
      return result;
    });
    query.set("status", result.status);
    if (result.topic) query.set("topic", result.topic);
  } catch (error) {
    query.set("status", error instanceof ForumError ? error.message : "failed");
    const thread = String(form.get("topic") ?? "");
    if (/^(square|[a-f0-9-]{36})$/.test(thread)) query.set("topic", thread);
  }
  if (issue) {
    if (path === "/discussions" && typeof form.get("group") === "string") {
      const group = String(form.get("group"));
      if (/^[a-f0-9-]{36}$/.test(group)) query.set("group", group);
    }
    query.set("issue", issue.id);
    revalidatePath("/issues/tracker/" + issue.id);
  }
  revalidatePath("/voices");
  revalidatePath("/statements");
  revalidatePath("/citizens/[userId]", "page");
  revalidatePath("/issues/tracker/[id]/organize","page");
  revalidatePath("/groups");
  revalidatePath("/notifications");
  revalidatePath("/discussions");
  redirect(path + "?" + query);
}
