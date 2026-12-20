import { getCommunityById, getLocalCommunityBundle } from "@/lib/community/communities";
import { GUEST_BROWSE_USER_ID } from "@/lib/auth/constants";

export function voiceJurisdictions(communityId: string) {
  if (!getCommunityById(communityId)) return [];
  return [...new Set(getLocalCommunityBundle(communityId).jurisdictionNames)];
}

export const voiceTagId = (userId: string) => `public-voice:${userId}`;
export const voiceTag = (communityId: string) => `public-voice-community:${communityId}`;

export const publicResident = {
  role: { in: ["citizen" as const, "trustedCitizen" as const, "verified_resident" as const] },
  isAnonymousPublic: false,
};

export const visibleVoice = (communityId: string) => ({
  ...publicResident,
  userTags: { some: { id: { startsWith: "public-voice:" }, value: voiceTag(communityId) } },
});

// Mirror the eligibility checks of /citizens/[userId]. Never expose account fields to clients.
export function publicVoiceAccount(account: { id?: string; emailVerificationStatus?: string; email: string; status: string; disabledAt: Date | null; userId: string | null } | null) {
  if (!account?.userId || (account.emailVerificationStatus !== undefined && account.emailVerificationStatus !== "verified") || account.status !== "active" || account.disabledAt ||
      account.userId === GUEST_BROWSE_USER_ID || account.id === GUEST_BROWSE_USER_ID) return false;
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

export function voiceProfilePath(profileId: string, communityId?: string) {
  const origin = communityId ? "?from=voices&communityId=" + encodeURIComponent(communityId) : "";
  return "/citizens/" + encodeURIComponent(profileId) + origin;
}
