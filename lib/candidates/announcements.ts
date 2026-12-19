import type { CampaignPromiseSummary, ElectionSummary } from "@/types/domain";

type Race = Pick<ElectionSummary, "id" | "officeTitle" | "jurisdictionName" | "electionStatus" | "electionDate" | "isCommunityVoteOnly">;
type Actor = { accountId: string; profileId: string | null; trusted: boolean; anonymous: boolean; moderator: boolean };

export type Announcement = {
  id: string;
  accountId: string;
  profileId: string;
  electionId: string;
  office: string;
  jurisdiction: string;
  electionDay: string | null;
  statement: string;
  promises: CampaignPromiseSummary[];
  revision: string;
};

export function announcementDay(race: Race, now = Date.now()) {
  const day = race.electionDate.slice(0, 10);
  return race.electionStatus !== "COMPLETED" && Date.parse(day + "T23:59:59Z") >= now ? day : null;
}

export function announce(
  rows: Announcement[], actor: Actor, race: Race,
  input: { consent: boolean; statement: string; promises: CampaignPromiseSummary[]; expectedRevision: string; id: string },
  now = Date.now(),
) {
  if (!actor.trusted || actor.anonymous || !actor.profileId || !input.consent || race.isCommunityVoteOnly ||
      !race.officeTitle.trim() || !race.jurisdictionName.trim() || !input.statement.trim() || input.statement.length > 1200) {
    throw new Error("announcement_unavailable");
  }
  const index = rows.findIndex(r => r.accountId === actor.accountId && r.electionId === race.id);
  const existing = rows[index];
  if ((existing?.revision ?? "") !== input.expectedRevision) throw new Error("stale_announcement");
  const next: Announcement = {
    id: existing?.id ?? input.id, accountId: actor.accountId, profileId: actor.profileId,
    electionId: race.id, office: race.officeTitle, jurisdiction: race.jurisdictionName,
    electionDay: announcementDay(race, now), statement: input.statement.trim(), promises: input.promises,
    revision: new Date(now).toISOString(),
  };
  if (existing) rows.splice(index, 1);
  rows.unshift(next);
  return next.id;
}

export function withdraw(rows: Announcement[], actor: Actor, id: string, revision: string) {
  // Even if voter verification lapses, owners can take down their public statement.
  const index = rows.findIndex(row => row.id === id && row.revision === revision &&
    (row.accountId === actor.accountId || actor.moderator));
  if (index === -1) throw new Error("announcement_unavailable");
  rows.splice(index, 1);
}
