"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCommunityById } from "@/lib/community/communities";
import { prisma } from "@/lib/prisma";
import { getVoiceViewer, voiceAccountFields } from "@/lib/profile/local-voices";
import { publicResident, publicVoiceAccount, visibleVoice, voiceProfilePath, voicesPath, voiceTag, voiceTagId } from "@/lib/profile/voice-policy";
import { getVisibilityOverrides } from "@/lib/profile/visibility";

// The actor always comes from the verified session, never a hidden form field.
export async function changeVoiceFollow(form: FormData) {
  const viewer = await getVoiceViewer();
  if (!viewer) redirect("/auth");
  const target = form.get("target");
  const community = form.get("community");
  const intent = form.get("intent");
  const profile = form.get("view") === "profile";
  const placeId = typeof community === "string" ? getCommunityById(community)?.id ?? "" : "";
  if (!profile && !placeId) redirect("/voices");
  if (typeof target !== "string" || !target || target.length > 160 || target === "." || target === "..") {
    redirect("/voices?change=unavailable");
  }
  const back = profile ? voiceProfilePath(target, placeId) : voicesPath(placeId, form.get("view") === "following");
  const status = back + (back.includes("?") ? "&" : "?") + "change=";
  if (target === viewer.profileId || target === viewer.accountId || (intent !== "follow" && intent !== "unfollow")) {
    redirect(status + "unavailable");
  }
  const visibility = intent === "follow" ? await getVisibilityOverrides() : {};

  const updated = await prisma.$transaction(async (tx) => {
    const pair = { followerUserId: viewer.profileId, followingUserId: target };
    const actor = await tx.identityAccount.findUnique({ where: { id: viewer.accountId }, select: voiceAccountFields });
    if (actor?.userId !== viewer.profileId || !publicVoiceAccount(actor)) return false;
    if (intent === "unfollow") {
      // Permit removal even if the other account changed its visibility.
      await tx.follow.deleteMany({ where: pair });
      return true;
    }
    const targetAccount = await tx.identityAccount.findUnique({ where: { userId: target }, select: voiceAccountFields });
    if (!targetAccount || targetAccount.userId !== target || !publicVoiceAccount(targetAccount) ||
        visibility[target] === false || visibility[targetAccount.id] === false) return false;
    const visible = await tx.user.findFirst({
      where: { id: target, ...(profile ? publicResident : visibleVoice(placeId)) }, select: { id: true },
    });
    if (!visible) return false;
    await tx.follow.upsert({ where: { followerUserId_followingUserId: pair }, create: pair, update: {} });
    return true;
  }).catch(() => false);
  if (!updated) redirect(status + "unavailable");
  revalidatePath("/voices");
  revalidatePath(voiceProfilePath(target));
  redirect(status + (intent === "follow" ? "followed" : "removed"));
}

// An explicit public tag keeps the private home preference and verified voting area separate.
export async function setVoiceCommunity(form: FormData) {
  const viewer = await getVoiceViewer();
  if (!viewer) redirect("/auth");
  const community = form.get("community");
  const intent = form.get("intent");
  if (typeof community !== "string" || !getCommunityById(community)) redirect("/voices");
  const back = voicesPath(community);
  if (intent !== "list" && intent !== "remove") redirect(back);
  const userId = viewer.profileId;
  const id = voiceTagId(userId);
  const updated = await prisma.$transaction(async (tx) => {
    const actor = await tx.identityAccount.findUnique({ where: { id: viewer.accountId }, select: voiceAccountFields });
    if (actor?.userId !== userId || !publicVoiceAccount(actor)) return false;
    if (intent === "remove") {
      await tx.userTag.deleteMany({ where: { id, userId } });
      return true;
    }
    const profile = await tx.user.findFirst({ where: { id: userId, ...publicResident }, select: { id: true } });
    if (!profile) return false;
    const value = voiceTag(community);
    await tx.userTag.upsert({ where: { id }, create: { id, userId, value }, update: { value } });
    return true;
  }).catch(() => false);
  if (!updated) redirect(back + "&change=unavailable");
  revalidatePath("/voices");
  redirect(back + (intent === "list" ? "&change=listed" : "&change=cleared"));
}
