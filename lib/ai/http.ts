import { z } from "zod";

export const filters = z.strictObject({
  query: z.string().max(100).trim().optional(),
  jurisdiction: z.string().max(80).trim().optional(),
  limit: z.string().regex(/^(?:[1-9]|1[0-9]|20)$/).transform(Number).optional(),
});

export function publicJson(value: unknown, status = 200, type = "application/json") {
  return Response.json(value, {
    status,
    headers: {
      "Content-Type": type + "; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": status === 200 ? "public, max-age=60, s-maxage=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
