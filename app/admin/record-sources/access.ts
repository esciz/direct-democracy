import "server-only";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { isIdentitySessionToken } from "@/lib/identity/session-tokens";

// Run after the existing admin permission and MFA checks. A hosted demo
// profile must never gain access to real submissions, even if enabled.
export async function requirePrivateReviewer() {
  if ((process.env.VERCEL || process.env.VERCEL_ENV || process.env.NODE_ENV === "production") &&
      !isIdentitySessionToken((await cookies()).get(MOCK_AUTH_COOKIE)?.value)) notFound();
}
