import { filters, publicJson } from "@/lib/ai/http";
import { searchRecords } from "@/lib/ai/service";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const args = filters.safeParse(Object.fromEntries(searchParams));
  if (!args.success || searchParams.size !== new Set(searchParams.keys()).size) {
    return publicJson({ error: "Use query (up to 100 characters), jurisdiction (up to 80) and limit (1–20) at most once each." }, 400);
  }
  return publicJson(await searchRecords(args.data));
}
