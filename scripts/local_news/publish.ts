import { readFile } from "node:fs/promises";
import { get,put } from "@vercel/blob";
import { screen } from "../../lib/news/screen";
import { editionPath, mergeEdition, validatedEdition } from "../../lib/news/coverage";

async function current() {
  const response=await get(editionPath,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(15000)});
  if (!response) return null;
  if (!response.stream || response.statusCode!==200 || !response.blob.etag || response.blob.size>180000)
    throw Error("news_read_failed");
  return {etag:response.blob.etag,edition:validatedEdition(await new Response(response.stream).json())};
}

async function main() {
  const bytes=await readFile(process.argv[2]);
  if (bytes.length>180000) throw Error("input_size");
  const input=validatedEdition(JSON.parse(bytes.toString("utf8")));
  const verifyOnly=process.argv[3]==="--check";
  if (!verifyOnly && (process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy" ||
      process.env.GITHUB_REF!=="refs/heads/main" || !process.env.BLOB_READ_WRITE_TOKEN)) throw Error("wrong_environment");
  const prior=verifyOnly ? null : await current();
  const edition=mergeEdition(prior?.edition??null,input);
  const suggested=edition.stories.filter(row=>screen(row).suggested).length;
  console.log("Screened for editorial review",edition.stories.length,"potential debates",suggested);
  const body=JSON.stringify(edition);
  if (Buffer.byteLength(body)>180000) throw Error("output_size");
  if (!verifyOnly) {
    await put(editionPath,body,{ access:"private",addRandomSuffix:false,contentType:"application/json",
      abortSignal:AbortSignal.timeout(15000),...(prior?{allowOverwrite:true,ifMatch:prior.etag}:{allowOverwrite:false}) });
    for (let i=0;i<4;i++) {
      if (JSON.stringify((await current())?.edition)===body) break;
      if (i===3) throw Error("news_readback");
      await new Promise(r=>setTimeout(r,1000*(i+1)));
    }
  }
  console.log(verifyOnly?"Checked":"Verified stored edition",edition.checkedAt,"feeds",input.sources.length,
    "current",input.stories.length,"rolling",edition.stories.length);
}
main().catch(()=>{console.error("Local headline refresh could not be confirmed. Check source availability and storage.");process.exitCode=1;});
