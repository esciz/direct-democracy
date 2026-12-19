import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE, GUEST_BROWSE_USER_ID } from "@/lib/auth/constants";
import { getDurableAuthUserById } from "@/lib/identity/durable-accounts";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { sessionHasRecentMfa } from "@/lib/identity/session-tokens";
import { prisma } from "@/lib/prisma";

export const participationMember = cache(async () => {
  if (await getActivePreviewContext()) return null;
  const session = await resolveDurableSession((await cookies()).get(MOCK_AUTH_COOKIE)?.value);
  if (!session) return null;
  const { account } = session;
  if (!account.userId || account.userId === GUEST_BROWSE_USER_ID || account.mustChangePassword ||
      account.emailVerificationStatus !== "verified" || account.mfaEnrollmentRequired ||
      (account.mfaEnabled && !sessionHasRecentMfa(session))) return null;
  const user = await getDurableAuthUserById(account.id);
  if (!user || user.profileUserId !== account.userId) return null;
  return {
    id: account.userId,
    accountId: account.id,
    role: user.role,
    moderator: ["admin", "platform_admin", "moderator"].includes(account.role) &&
      (!account.mfaEnabled || sessionHasRecentMfa(session)),
    community: user.primaryCommunityId,
    publicName: user.isAnonymousPublic ? null : user.name,
  };
});

// Resolve names at read time. A member who goes private immediately loses
// the public byline and profile link, even for a previously published reply.
export async function publicNames(ids: string[]) {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const active = await prisma.identityAccount.findMany({
    where: { userId: { in: [...new Set(ids)] }, status: "active", disabledAt: null, emailVerificationStatus: "verified" },
    select: { userId: true },
  }).catch(() => []);
  if (!active.length) return names;
  const rows = await prisma.user.findMany({
    where: { id: { in: active.flatMap(row => row.userId ? [row.userId] : []) }, isAnonymousPublic: false },
    select: { id: true, name: true },
  }).catch(() => []);
  for (const row of rows) names.set(row.id, row.name);
  return names;
}
