"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getVoiceAccess, voiceFields } from "@/lib/voices/access";
import { canReviewRequest, requestPrefix, voicePolicy } from "@/lib/voices/policy";

const reviewPath = "/voices/review";

function refresh() {
  revalidatePath("/voices");
  revalidatePath(reviewPath);
  revalidatePath("/debates");
}

export async function requestVoiceReview(form: FormData) {
  const actor = await getVoiceAccess();
  if (!actor?.canRequest) redirect(reviewPath);
  const sample = form.get("sample");
  if (typeof sample !== "string" || sample.trim().length < 20 || sample.length > 500) redirect(reviewPath + "?error=sample");

  // A pending row carries no rights. Keep the example private and serialize duplicate attempts.
  const saved = await prisma.$transaction(async tx => {
    const account = await tx.identityAccount.findUnique({ where: { id: actor.accountId }, select: voiceFields });
    if (!account || !voicePolicy(account).canRequest) return false;
    await tx.identityTrustedCitizenGrant.create({
      data: {
        id: requestPrefix + randomUUID(), accountId: account.id, status: "pending", capabilities: [],
        grantReason: sample.trim(), grantedBy: account.id, grantedAt: new Date(),
      },
    });
    return true;
  }, { isolationLevel: "Serializable" }).catch(() => false);
  refresh();
  redirect(saved ? reviewPath : reviewPath + "?error=changed");
}

export async function decideVoiceReview(form: FormData) {
  const reviewer = await getVoiceAccess();
  const id = form.get("id");
  const decision = form.get("decision");
  if (!reviewer?.canReview || typeof id !== "string" || typeof decision !== "string") redirect(reviewPath);
  const saved = await prisma.$transaction(async tx => {
    const row = await tx.identityTrustedCitizenGrant.findUnique({
      where: { id }, select: { status: true, account: { select: voiceFields } },
    });
    if (!row || !canReviewRequest(reviewer, row.account, id, decision)) return false;
    const now = new Date();
    const result = await tx.identityTrustedCitizenGrant.updateMany({
      where: { id, accountId: row.account.id, status: row.status, revokedAt: null, suspendedAt: null },
      data: decision === "revoke"
        ? { status: "revoked", revokedAt: now, reviewNotes: "Revoked by " + reviewer.accountId }
        : {
            status: decision === "approve" ? "active" : "declined",
            capabilities: decision === "approve" ? ["create_debates", "announce_candidacy"] : [],
            grantedAt: now, grantedBy: reviewer.accountId,
          },
    });
    return result.count === 1;
  }, { isolationLevel: "Serializable" }).catch(() => false);
  refresh();
  redirect(saved ? reviewPath + "?review=updated" : reviewPath + "?error=changed");
}
