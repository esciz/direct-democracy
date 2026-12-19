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

export const agendaFilters = filters.extend({ meetingId: z.string().max(240).trim().optional() });
export const voteFilters = agendaFilters.extend({ official: z.string().max(100).trim().optional() });
const observation = z.string().regex(/^[a-z0-9-]{1,100}$/);
export const campaignFilters = filters.extend({ candidateId: observation.optional() });
export const comparisonFilters = z.strictObject({
  ids: z.string().max(403).transform(value => value.split(",")).pipe(
    z.array(observation).min(2).max(4).refine(ids => new Set(ids).size === ids.length)),
});

export function searchRoute<T extends object>(schema: z.ZodType<T>, search: (input: T) => Promise<object | null>) {
  return async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const args = schema.safeParse(Object.fromEntries(searchParams));
    if (!args.success || searchParams.size !== new Set(searchParams.keys()).size) {
      return publicJson({ error: "Invalid or duplicate parameters. See /openapi.json for supported filters." }, 400);
    }
    const result = await search(args.data);
    return result ? publicJson(result) : publicJson({ error: "No matching report. Use candidateId values returned by /api/ai/campaigns." }, 404);
  };
}
