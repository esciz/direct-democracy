"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { participationMember } from "@/lib/participation/member";
import { saveFollow, TrackerChanged } from "./follows";
import { getTimeline } from "./timeline";
import { topicById, topicHref } from "./topics";

function field(form: FormData, name: string) {
  const entries = form.getAll(name);
  return entries.length === 1 && typeof entries[0] === "string" ? entries[0] : "";
}

export async function updateTracker(form: FormData) {
  const id = field(form, "id");
  const topic = topicById(id);
  const intent = field(form, "intent");
  if (!topic || topic.id !== id || (intent !== "follow" && intent !== "read" && intent !== "unfollow")) {
    redirect("/issues/tracker?tracker=error");
  }

  let status: string;
  try {
    const member = await participationMember();
    if (!member?.accountId) {
      status = "signin";
    } else {
      let visible: string[] = [];
      if (intent !== "unfollow") {
        const version = field(form, "version");
        if (!/^[a-f0-9]{64}$/.test(version)) throw new TrackerChanged();
        const timeline = await getTimeline(topic);
        if (version !== timeline.version) throw new TrackerChanged();
        visible = timeline.events.map(event => event.token);
      }
      status = await saveFollow(member.accountId, id, intent, visible);
      revalidatePath("/issues/tracker/" + id);
      revalidatePath("/issues/tracker/" + id + "/organize");
      revalidatePath("/issues/tracker");
      revalidatePath("/issues");
      revalidatePath("/profile/updates");
      revalidatePath("/notifications");
    }
  } catch (error) {
    status = error instanceof TrackerChanged ? "changed" : "error";
  }

  redirect(topicHref(topic) + "&tracker=" + status);
}
