"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { topicById } from "@/lib/issue-tracker/topics";
import { changeIssuePetition, petitionsHref, startHref, PetitionError } from "./issue-petitions";

export async function updateIssuePetition(form: FormData) {
  const id = form.get("issue");
  const topic = typeof id === "string" && form.getAll("issue").length === 1 ? topicById(id) : null;
  if (!topic) redirect("/petitions");
  let location: string;
  try {
    const anchor = await changeIssuePetition(topic, form);
    revalidatePath("/issues/tracker/" + topic.id);
    revalidatePath("/issues/tracker/" + topic.id + "/organize");
    revalidatePath("/petitions/issues/" + topic.id);
    revalidatePath("/petitions");
    location = petitionsHref(topic) + "&result=saved" + (anchor ? "#petition-" + anchor : "");
  } catch (error) {
    const code = error instanceof PetitionError ? error.message : "unavailable";
    const target = form.get("action") === "create" ? startHref(topic) : petitionsHref(topic);
    location = target + "&result=" + code;
  }
  redirect(location);
}
