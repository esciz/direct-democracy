import { publicJson } from "@/lib/ai/http";
import { getRecord } from "@/lib/ai/service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getRecord(id);
  return record ? publicJson(record) : publicJson({ error: "No reviewed timeline found for this ID." }, 404);
}
