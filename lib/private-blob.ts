import { BlobNotFoundError, get, head } from "@vercel/blob";

// Take the storage API's version before reading the current bytes. A download
// may return a differently formatted HTTP ETag. Never send that header as the
// storage write condition. A concurrent update causes put(ifMatch) to fail.
export async function privateBlobForUpdate(pathname:string,timeout=8000,api={head,get}) {
  let etag:string;
  try {
    const metadata=await api.head(pathname,{abortSignal:AbortSignal.timeout(timeout)});
    if (!metadata.etag || metadata.pathname!==pathname) throw Error("invalid_blob_metadata");
    etag=metadata.etag;
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
  const result=await api.get(pathname,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(timeout)});
  if (result?.statusCode!==200 || !result.stream) throw Error("missing_blob_body");
  return {etag,stream:result.stream,size:result.blob.size,sameVersionHeader:result.blob.etag===etag};
}
