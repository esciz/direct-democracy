import "server-only";

import { cookies } from "next/headers";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { isGuestUserId } from "@/lib/auth/session";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { durableAdminSecurityGate, sessionHasRecentMfa } from "@/lib/identity/session-tokens";
import { prisma } from "@/lib/prisma";
import type { UserRole } from "@/types/domain";
import { voicePolicy } from "./policy";

export const voiceFields = {
  id: true, userId: true, name: true, role: true, status: true, disabledAt: true, emailVerificationStatus: true,
  verificationClaims: {
    where: { claimType: "voter" },
    select: {
      claimType: true, status: true, reviewerId: true, reviewedAt: true, verifiedAt: true,
      expiresAt: true, revocationReason: true,
    },
  },
  trustedCitizenGrants: {
    orderBy: { grantedAt: "desc" as const },
    select: {
      id: true, capabilities: true, status: true, grantedAt: true, grantedBy: true, expiresAt: true, revokedAt: true, suspendedAt: true,
    },
  },
};

// Always resolve the live session for writes. The profile's visible role can be previewed,
// while a grant and its verification claims belong to the identity account.
export async function getVoiceAccess() {
  if (await getActivePreviewContext()) return null;
  const session = await resolveDurableSession((await cookies()).get(MOCK_AUTH_COOKIE)?.value);
  if (!session || session.account.mustChangePassword || session.account.mfaEnrollmentRequired ||
      (session.account.mfaEnabled && !sessionHasRecentMfa(session)) || isGuestUserId(session.accountId) || isGuestUserId(session.account.userId)) return null;
  const account = await prisma.identityAccount.findUnique({ where: { id: session.accountId }, select: voiceFields });
  if (!account || account.disabledAt || account.status !== "active") return null;
  const profile = account.userId
    ? await prisma.user.findUnique({ where: { id: account.userId }, select: { name: true, isAnonymousPublic: true } })
    : null;
  const permission = "trusted_citizen.manage";
  const canReview = durableAdminSecurityGate(session) === "ok" && (
    hasAdminPermission({ role: account.role as UserRole }, permission) ||
    session.account.permissionGrants.some(g => g.permission === permission && !g.revokedAt)
  );
  return {
    accountId: account.id, profileId: account.userId, name: profile?.name ?? account.name, anonymous: profile?.isAnonymousPublic ?? true,
    moderator: ["admin", "platform_admin", "moderator"].includes(account.role),
    canReview, ...voicePolicy(account),
  };
}

export type VoiceAccess = NonNullable<Awaited<ReturnType<typeof getVoiceAccess>>>;
