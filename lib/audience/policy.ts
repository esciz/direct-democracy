import { createHmac } from "node:crypto";
import { PUBLIC_SESSION_VALUE } from "../auth/constants";
import { isIdentitySessionToken, sessionIsActive } from "../identity/session-tokens";
import type { Visitor } from "./metrics";

type Session = {
  accountId: string; revokedAt: Date | null; expiresAt: Date; suspicious: boolean;
  account: { status: string; disabledAt: Date | null; role: string; emailVerificationStatus: string;
    mustChangePassword: boolean; permissionGrants: unknown[] };
};
export function acceptsRequest(url: Pick<URL, "origin" | "search">, headers: Headers, environment?: string) {
  const ua = headers.get("user-agent") ?? "";
  return (!environment || environment === "production") &&
    (!environment || ["https://www.directyourdemocracy.com", "https://directyourdemocracy.com"].includes(url.origin)) &&
    !url.search && headers.get("origin") === url.origin && headers.get("sec-fetch-site") === "same-origin" &&
    headers.get("x-dd-opt-in") === "yes" &&
    headers.get("sec-gpc") !== "1" && headers.get("dnt") !== "1" &&
    !headers.has("next-router-prefetch") && !headers.has("purpose") && !headers.has("sec-purpose") &&
    ua.length > 0 && !/bot\b|spider|crawler|headless|lighthouse|playwright|puppeteer|curl|wget|uptime|preview|slurp|monitor/i.test(ua);
}

// Bind the opt-in to one sign-in. The tag is never an authentication credential.
// An existing guest opt-in cannot silently enable account tracking on a shared device.
export function consentTag(cookie?: string) {
  return isIdentitySessionToken(cookie) ?
    "m-" + createHmac("sha256", cookie).update("audience-choice-v1").digest("hex").slice(0,34) : null;
}

export async function audienceVisitor(cookie: string | undefined, preview: boolean, supplied: string,
  resolve: (token: string) => Promise<Session | null>): Promise<Visitor | null> {
  if (preview) return null;
  if (cookie === undefined || cookie === PUBLIC_SESSION_VALUE) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(supplied) ?
      { group: "guests", token: supplied } : null;
  }
  // Never fall back to a guest measurement for seeded, staff or expired sign-ins.
  if (!isIdentitySessionToken(cookie) || supplied !== consentTag(cookie)) return null;
  const session = await resolve(cookie);
  if (!session || !sessionIsActive(session) || session.suspicious || !session.accountId) return null;
  const a = session.account;
  if (a.permissionGrants.length || a.emailVerificationStatus !== "verified" || a.mustChangePassword ||
      !["citizen","trustedCitizen","verified_resident","public_user","official","media","candidate"].includes(a.role)) return null;
  return { group: "members", token: session.accountId };
}
