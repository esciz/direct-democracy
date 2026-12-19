// Evaluate only database records belonging to an active, non-preview identity session.
// Follow counters, verification cookies, public profile claims and demo roles are not inputs.
type Claim = {
  claimType: string; status: string; verifiedAt: Date | null; expiresAt: Date | null;
  reviewerId: string | null; reviewedAt: Date | null; revocationReason: string | null;
};
type Grant = {
  id: string; status: string; grantedBy: string; grantedAt: Date; capabilities: string[];
  expiresAt: Date | null; suspendedAt: Date | null; revokedAt: Date | null;
};
export type VoiceAccount = {
  id: string; userId: string | null; role: string; status: string; disabledAt: Date | null;
  emailVerificationStatus: string; verificationClaims: Claim[]; trustedCitizenGrants: Grant[];
};

export const requestPrefix = "voice-request-";

function live(until: Date | null, now: number) {
  return until === null || until.getTime() > now;
}

export function voicePolicy(account: VoiceAccount, now = Date.now()) {
  const independent = (id: string | null) => Boolean(id?.trim() && id !== account.id && id !== account.userId);
  const active = account.status === "active" && !account.disabledAt;
  const emailVerified = active && account.emailVerificationStatus === "verified";
  const voterVerified = active && account.verificationClaims.some(c =>
    c.claimType === "voter" && (c.status === "matched" || c.status === "verified") &&
    c.verifiedAt && c.verifiedAt.getTime() <= now && live(c.expiresAt, now) && !c.revocationReason &&
    independent(c.reviewerId) && (c.reviewerId === "automated_voter_file_provider" ||
      (c.reviewedAt && c.reviewedAt.getTime() <= now)));
  const grants = account.trustedCitizenGrants;
  const suspended = grants.some(g => g.status === "suspended" || (g.suspendedAt && !g.revokedAt));
  const hasGrant = grants.some(g => g.status === "active" && independent(g.grantedBy) &&
    g.capabilities.includes("create_debates") && g.capabilities.includes("announce_candidacy") &&
    !g.revokedAt && !g.suspendedAt && g.grantedAt.getTime() <= now && live(g.expiresAt, now));
  const trustedRole = account.role === "trustedCitizen";
  const trusted = !suspended && emailVerified && voterVerified && (trustedRole || hasGrant);
  const request = grants.find(g => g.id.startsWith(requestPrefix));
  const pending = grants.some(g => g.status === "pending" && !g.revokedAt && !g.suspendedAt);
  const canRequest = emailVerified && voterVerified && !trusted && !pending &&
    ["citizen", "verified_resident", "official", "candidate"].includes(account.role) &&
    !suspended;
  return { emailVerified, voterVerified, trusted, canRequest, pending, latest: request?.status ?? null };
}

export function canReviewRequest(
  reviewer: { accountId: string; canReview: boolean },
  target: VoiceAccount,
  id: string,
  decision: string,
  now = Date.now(),
) {
  const request = target.trustedCitizenGrants.find(g => g.id === id);
  if (!reviewer.canReview || reviewer.accountId === target.id || !id.startsWith(requestPrefix) ||
      !request || request.revokedAt || request.suspendedAt) return false;
  if (decision === "revoke") return request.status === "active";
  if (request.status !== "pending") return false;
  if (decision === "decline") return true;
  // Approval requires the applicant still qualifies and no competing grant has superseded this one.
  return decision === "approve" && voicePolicy({
    ...target, trustedCitizenGrants: target.trustedCitizenGrants.filter(g => g.id !== id),
  }, now).canRequest;
}
