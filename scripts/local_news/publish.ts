import { readFile } from "node:fs/promises";
import { get,put,BlobPreconditionFailedError,BlobAccessError } from "@vercel/blob";
import { privateBlobForUpdate } from "../../lib/private-blob";
import { screen } from "../../lib/news/screen";
import { editionFor, mergeEdition, validatedEdition } from "../../lib/news/coverage";
import { requireRegion } from "../../lib/news/regions";
const region=requireRegion(process.argv[4]??"carson-city");
const editionPath=editionFor(region.communityId);

let stage="input";
async function current() {
  const response=await get(editionPath,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(15000)});
  if (!response) return null;
  if (!response.stream || response.statusCode!==200 || !response.blob.etag || response.blob.size>180000)
    throw Error("news_read_failed");
  return validatedEdition(await new Response(response.stream).json(),Date.now(),region);
}

async function main() {
  const bytes=await readFile(process.argv[2]);
  if (bytes.length>180000) throw Error("input_size");
  const input=validatedEdition(JSON.parse(bytes.toString("utf8")),Date.now(),region);
  const verifyOnly=process.argv[3]==="--check";
  if (!verifyOnly && (process.argv[3]!=="--store" || process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy" ||
      process.env.GITHUB_REF!=="refs/heads/main" || !process.env.BLOB_READ_WRITE_TOKEN)) throw Error("wrong_environment");
  stage="read current version";
  const prior=verifyOnly ? null : await privateBlobForUpdate(editionPath,15000);
  if (prior && prior.size>180000) throw Error("news_read_failed");
  if (prior) console.log("Previous edition found. Download and storage version labels agree:",prior.sameVersionHeader);
  stage="validate and merge";
  const previous=prior ? validatedEdition(await new Response(prior.stream).json(),Date.now(),region) : null;
  const edition=mergeEdition(previous,input,Date.now(),region);
  const suggested=edition.stories.filter(row=>screen(row,[],region).suggested).length;
  console.log("Screened for editorial review",edition.stories.length,"potential debates",suggested);
  const body=JSON.stringify(edition);
  if (Buffer.byteLength(body)>180000) throw Error("output_size");
  if (!verifyOnly) {
    stage=prior?"conditional update":"initial write";
    await put(editionPath,body,{ access:"private",addRandomSuffix:false,contentType:"application/json",
      abortSignal:AbortSignal.timeout(15000),...(prior?{allowOverwrite:true,ifMatch:prior.etag}:{allowOverwrite:false}) });
    stage="read back and verify";
    for (let i=0;i<4;i++) {
      if (JSON.stringify(await current())===body) break;
      if (i===3) throw Error("news_readback");
      await new Promise(r=>setTimeout(r,1000*(i+1)));
    }
  }
  console.log(verifyOnly?"Checked":"Verified stored edition",edition.checkedAt,"feeds",input.sources.length,
    "current",input.stories.length,"rolling",edition.stories.length);
}
main().catch(error=>{
  const reason=error instanceof BlobPreconditionFailedError ? "concurrent change" :
    error instanceof BlobAccessError ? "access denied" : error instanceof Error && /^Blob[A-Za-z]*Error$/.test(error.constructor.name) ?
      error.constructor.name : "operation failed";
  console.error("Local headline refresh stopped during",stage,"("+reason+").");
  process.exitCode=1;
});
