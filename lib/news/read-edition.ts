import { cache } from "react";
import { get } from "@vercel/blob";
import { editionPath, validatedEdition, editionItems, type Edition } from "./coverage";

// No live publisher requests or writes on a page view. The feed can still show
// the reviewed story if the independent publisher refresh is unavailable.
export const readLocalNews = cache(async () => {
  let edition:Edition|null = null;
  try {
    if (process.env.VERCEL_ENV==="production" || process.env.BLOB_READ_WRITE_TOKEN) {
      const result=await get(editionPath,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(1400)});
      if (result?.statusCode===200 && result.stream && result.blob.size<=180000) {
        edition=validatedEdition(await new Response(result.stream).json());
      }
    }
  } catch {
    edition=null;
  }
  return {edition,items:editionItems(edition)};
});
