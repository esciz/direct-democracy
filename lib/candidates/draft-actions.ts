"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getElectionById } from "@/lib/server/elections-context";
import { getVoiceAccess } from "@/lib/voices/access";
import type { CampaignPromiseSummary, CandidateDraftSummary } from "@/types/domain";
import { upsertCandidateDraft } from "./drafts";
import { announce, withdraw } from "./announcements";
import { changeAnnouncements } from "./announcement-store";

const announcements = "/voices/announcements";
const races = "/run-for-office/races";

async function draftFields(form: FormData) {
  const id = form.get("electionId");
  if (typeof id !== "string" || id.length > 200) redirect(races);
  // Only use canonical election data, even when editing older cookie-backed drafts.
  const race = await getElectionById(id);
  if (!race) redirect(races);
  const path = races + "/" + encodeURIComponent(race.id);
  function text(name: string, limit: number) {
    const value = form.get(name) ?? "";
    if (typeof value !== "string" || value.length > limit) redirect(path + "?error=length");
    return value.trim();
  }
  const promises: CampaignPromiseSummary[] = [];
  for (let i = 0; i < 4; i++) {
    const title = text("promiseTitle" + i, 100);
    if (title) promises.push({
      id: "draft_promise_" + i, title, category: text("promiseCategory" + i, 60) || null,
      description: text("promiseDescription" + i, 400), status: null, notes: null,
    });
  }
  return { race, path, promises, statement: text("bio", 1200) };
}

export async function saveCandidateDraft(form: FormData) {
  const actor = await getVoiceAccess();
  if (!actor) redirect("/auth?next=%2Frun-for-office%2Fraces");
  const { race, path, promises, statement } = await draftFields(form);
  const revision = form.get("draftRevision");
  if (typeof revision !== "string") redirect(path + "?error=changed");
  const now = new Date().toISOString();
  const draft: CandidateDraftSummary = {
    id: `candidate_draft_${actor.accountId}_${race.id}`, userId: actor.accountId,
    electionId: race.id, officeSought: race.officeTitle, jurisdictionName: race.jurisdictionName,
    electionTitle: race.title, electionDate: race.electionDate,
    bio: statement || null, campaignPromises: promises, isPublished: false, publishedCandidateProfileId: null,
    createdAt: now, updatedAt: now,
  };
  const saved = await upsertCandidateDraft(draft, revision).then(() => true).catch(() => false);
  if (!saved) redirect(path + "?error=changed");
  redirect(path + "?saved=draft");
}

export async function publishCandidateDraft(form: FormData) {
  const actor = await getVoiceAccess();
  if (!actor?.trusted) redirect("/voices/review");
  const { race, path, promises, statement } = await draftFields(form);
  if (actor.anonymous || !actor.profileId) redirect(path + "?error=privacy");
  if (!statement || form.get("consent") !== "yes") redirect(path + "?error=consent");
  const expected = form.get("revision");
  if (typeof expected !== "string") redirect(path + "?error=changed");
  const id = await changeAnnouncements(rows => announce(rows, actor, race, {
    consent: true, statement, promises, expectedRevision: expected, id: randomUUID(),
  })).catch(() => null);
  if (!id) redirect(path + "?error=changed");
  revalidatePath(announcements);
  revalidatePath("/citizens/[userId]", "page");
  redirect(announcements + "#" + id);
}

export async function withdrawAnnouncement(form: FormData) {
  const actor = await getVoiceAccess();
  const id = form.get("id");
  const revision = form.get("revision");
  if (!actor || typeof id !== "string" || typeof revision !== "string") redirect(announcements);
  const ok = await changeAnnouncements(rows => {
    withdraw(rows, actor, id, revision);
    return true;
  }).catch(() => false);
  revalidatePath(announcements);
  revalidatePath("/citizens/[userId]", "page");
  redirect(ok ? announcements : announcements + "?error=changed");
}
