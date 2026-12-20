"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { participationMember } from "@/lib/participation/member";
import { changeCollection } from "@/lib/participation/storage";
import { emptyRatings, RatingError, ratingKey, resolveRatingTarget, updateRating } from "./ratings";
import { resolveStatement } from "./resolve";
import { statementHref } from "./subject";

export async function changeStatementRating(form: FormData) {
  let path = "/statements";
  let status: string;
  try {
    const member = await participationMember();
    const { statement, id } = await resolveRatingTarget(form.get("path"), resolveStatement);
    path = statementHref(statement);
    if (!member) throw new RatingError("signin");
    status = await changeCollection(ratingKey(id), emptyRatings, data =>
      updateRating(data, id, statement, member, form));
    revalidatePath(path);
    revalidatePath("/statements");
    revalidatePath("/credibility");
    revalidatePath("/citizens/[userId]", "page");
  } catch (error) {
    status = error instanceof RatingError ? error.message : "failed";
  }
  redirect(path + "?status=" + status + (path === "/statements" ? "" : "#ratings"));
}
