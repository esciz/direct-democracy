import type { NextRequest } from "next/server";
import { ADMIN_PREVIEW_COOKIE } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { acceptsRequest, audienceVisitor } from "@/lib/audience/policy";
import { observe } from "@/lib/audience/store";

export const runtime = "nodejs";
function done(status = 204) {
  return new Response(null, { status, headers: { "Cache-Control": "private, no-store" } });
}

// A small, fixed POST. No URL, document ID, account ID or arbitrary event metadata.
export async function POST(request: NextRequest) {
  const headers = request.headers;
  // Next normalizes loopback hosts. Compare the browser's exact Host and Origin
  // while requiring a known HTTPS public origin on the hosted service.
  const host = headers.get("host");
  const protocol = process.env.VERCEL_ENV ? "https:" : request.nextUrl.protocol;
  const url = { origin: protocol + "//" + host, search: request.nextUrl.search };
  if (!host || !acceptsRequest(url, headers, process.env.VERCEL_ENV)) return done(403);
  const signal = headers.get("x-dd-activity");
  if (signal !== "active" && signal !== "source") return done(400);
  if (headers.get("content-length") !== "36") return done(400);
  try {
    const visitor = await audienceVisitor(request.cookies.get(MOCK_AUTH_COOKIE)?.value,
      request.cookies.has(ADMIN_PREVIEW_COOKIE), await request.text(), resolveDurableSession);
    if (visitor) await observe(visitor, signal);
    return done();
  } catch {
    return done(503);
  }
}
