"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/admin/permissions";
import { isTopic } from "@/lib/records/source-topics";
import { reviewSource } from "@/lib/records/source-inbox";
import { requirePrivateReviewer } from "./access";

export async function reviewRecord(form: FormData) {
  const reviewer = await requireAdminSession("review.approve");
  await requirePrivateReviewer();
  const topic = form.get("topic");
  if (!isTopic(topic)) redirect("/admin/record-sources?result=error");
  const path = "/admin/record-sources?topic="+topic;
  try {
    await reviewSource(topic,form,reviewer.id);
  } catch {
    redirect(path+"&result=error");
  }
  revalidatePath("/admin/record-sources");
  revalidatePath("/records");
  revalidatePath("/records/state-filings");
  redirect(path+"&result=saved");
}
