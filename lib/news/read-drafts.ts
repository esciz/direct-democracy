import "server-only";
import { get } from "@vercel/blob";
import { draftPath,recipe,type DraftFile } from "./interpretation";
import type { NewsRegion } from "./regions";

// Only the authorized editorial page and its guarded server action import this.
export async function readDrafts(region:NewsRegion):Promise<DraftFile|null> {
  if (process.env.VERCEL_ENV!=="production" && !process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const r=await get(draftPath(region),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(4200)});
    if (r?.statusCode!==200 || !r.stream || r.blob.size>400000) return null;
    const data=await new Response(r.stream).json() as DraftFile;
    return data?.communityId===region.communityId && data.recipe===recipe && data.rows?data:null;
  } catch { return null; }
}
