import { getCommunityById, getLocalCommunityBundle } from "@/lib/community/communities";

export function voiceJurisdictions(communityId: string) {
  if (!getCommunityById(communityId)) return [];
  return [...new Set(getLocalCommunityBundle(communityId).jurisdictionNames)];
}

export const voiceTagId = (userId: string) => `public-voice:${userId}`;
export const voiceTag = (communityId: string) => `public-voice-community:${communityId}`;

export const publicResident = {
  role: { in: ["citizen" as const, "trustedCitizen" as const] },
  isAnonymousPublic: false,
};

export const visibleVoice = (communityId: string) => ({
  ...publicResident,
  userTags: { some: { id: { startsWith: "public-voice:" }, value: voiceTag(communityId) } },
});

// Mirror the eligibility checks of /citizens/[userId]. Never expose account fields to clients.
export function publicVoiceAccount(account: { email: string; status: string; disabledAt: Date | null; userId: string | null } | null) {
  if (!account?.userId || account.status !== "active" || account.disabledAt) return false;
  const email = account.email.trim().toLowerCase();
  return Boolean(email) && !email.endsWith("@directdemocracy.local") && !email.endsWith("@example.com") && !email.includes("smoke");
}

export function voicePostFilter(communityId: string, reported: string[]) {
  return {
    status: "PUBLISHED" as const,
    jurisdiction: { name: { in: voiceJurisdictions(communityId) } },
    promotedLabel: null,
    factualClaimFlags: { none: {} },
    id: { notIn: reported },
  };
}

export function voicesPath(communityId: string, following = false) {
  return `/voices?communityId=${encodeURIComponent(communityId)}${following ? "&view=following" : ""}`;
}
