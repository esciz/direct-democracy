import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { auroraBytes, projectBulk, type AuroraCheck } from "@/lib/financials/aurora-summary";
import { archiveGet, archivePut } from "@/lib/dataops/archive-store";

const limit = 128 * 1024 * 1024;
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const key = (sha: string) => "civic-data/objects/" + sha;

// This reads only a content-addressed private object explicitly selected by
// the operator. No arbitrary URL, portal cookie or recurring request form.
type ReadArchive = (key:string, options:Parameters<typeof archiveGet>[1]) => Promise<{statusCode:number;stream:ReadableStream<Uint8Array>|null}|null>;
export async function readPinned(sha: string, read:ReadArchive = archiveGet) {
  if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error("invalid_aurora_fingerprint");
  const response = await read(key(sha), { access:"private", useCache:false, abortSignal:AbortSignal.timeout(120_000) });
  if (response?.statusCode !== 200 || !response.stream) throw new Error("aurora_file_unavailable");
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = response.stream.getReader();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error("oversized_aurora_file");
      chunks.push(Buffer.from(chunk.value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = Buffer.concat(chunks);
  if (!size || hash(bytes) !== sha) throw new Error("aurora_file_changed");
  return bytes;
}

export async function compareBulk(bytes:Buffer) {
  if (!bytes.length || bytes.length > limit) throw new Error("invalid_aurora_size");
  const folder = await mkdtemp(join(tmpdir(),"nv-compare-"));
  try {
    const zip = join(folder,"input.zip"), seed = join(folder,"forms.json");
    await writeFile(zip,bytes,{ mode:0o600 });
    await writeFile(seed,auroraBytes,{ mode:0o600 });
    const r = spawnSync("python3",["-I","-B","scripts/records/aurora_bulk.py",zip,"--forms",seed],{
      encoding:"utf8", timeout:180_000, maxBuffer:512_000, env:{PATH:process.env.PATH,NODE_ENV:process.env.NODE_ENV || "production"},
    });
    if (r.status!==0) throw new Error("aurora_file_rejected");
    return projectBulk(JSON.parse(r.stdout),hash(bytes));
  } finally { await rm(folder,{recursive:true,force:true}); }
}

export async function scheduledBulk(allowNetwork: boolean, pinned = process.env.CIVIC_NV_AURORA_SHA256): Promise<AuroraCheck> {
  if (!pinned) return {status:"not_configured"};
  if (allowNetwork) try { return await compareBulk(await readPinned(pinned)); }
  catch { console.warn("Nevada bulk comparison unavailable. Check the private archive and file layout."); }
  return {status:"unavailable"};
}

async function main() {
  const [file,option,...extra] = process.argv.slice(2);
  if (!file || (option && option !== "--store-private-copy") || extra.length || !(await stat(file)).isFile() ||
      (await stat(file)).size > limit) throw new Error("invalid_aurora_input");
  const bytes = await readFile(file);
  const summary = await compareBulk(bytes);
  if (option === "--store-private-copy") {
    const sha = hash(bytes);
    await archivePut(key(sha),bytes,{access:"private",addRandomSuffix:false,allowOverwrite:false,
      multipart:true,contentType:"application/zip",abortSignal:AbortSignal.timeout(180_000)});
    await readPinned(sha);
    console.log("Verified private archive copy. Worker setting CIVIC_NV_AURORA_SHA256=" + sha);
  }
  console.log(JSON.stringify(summary));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(()=>{
  console.error("Unable to validate the Nevada export or confirm private storage. No totals were imported.");
  process.exitCode=1;
});
