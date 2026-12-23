/** Separate append-only journal. The existing daily research brief remains immutable. */
import { get, list, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { confirm, dayAt } from "./store";

const prefix = "civic-research/v1/verification/";
const keyPattern = /^civic-research\/v1\/verification\/\d{13}-[a-f0-9]{64}\.json\.gz$/;
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const opts = () => ({access:"private" as const, useCache:false, abortSignal:AbortSignal.timeout(30000)});
const limit = 8*1024*1024;

export function decodeAudit(bytes: Buffer) {
  if (bytes.length>limit) throw Error("size");
  const value = JSON.parse(gunzipSync(bytes,{maxOutputLength:limit*4}).toString("utf8"));
  if (value?.version!==1 || !/^[a-f0-9]{64}$/.test(value.release) || !value.report ||
      !Number.isSafeInteger(value.started) || value.day!==dayAt(new Date(value.started)) ||
      !Number.isFinite(Date.parse(value.createdAt)) || !Array.isArray(value.issues) ||
      !Array.isArray(value.held) || !value.sections || !value.providers ||
      value.issues.length>30000 || new Set(value.issues.map((i:{key:string})=>i.key)).size!==value.issues.length)
    throw Error("invalid_verification");
  return value;
}

export function transition(prior: Buffer|null, bytes: Buffer, live: {id:string;createdAt:string}) {
  const value=decodeAudit(bytes);
  const prev=prior && decodeAudit(prior);
  if (value.parent!==(prior ? digest(prior) : null) ||
      value.release!==live.id || value.createdAt!==live.createdAt ||
      (prev && (value.started<=prev.started || Date.parse(value.createdAt)<Date.parse(prev.createdAt))))
    throw Error("stale_verification");
  return prefix + value.started + "-" + digest(bytes) + ".json.gz";
}

async function readKey(key:string) {
  if (!keyPattern.test(key)) throw Error("invalid_path");
  const file=await get(key,opts());
  if (!file || file.statusCode!==200 || !file.stream || file.blob.size>limit) throw Error("missing_snapshot");
  const bytes=Buffer.from(await new Response(file.stream).arrayBuffer());
  const value=decodeAudit(bytes);
  if (key!==prefix+value.started+"-"+digest(bytes)+".json.gz") throw Error("digest");
  return bytes;
}

async function latest() {
  let cursor:string|undefined, last="";
  do {
    const page=await list({prefix,cursor,limit:1000,abortSignal:AbortSignal.timeout(30000)});
    for (const file of page.blobs) {
      if (!keyPattern.test(file.pathname)) throw Error("unexpected_key");
      if (file.pathname>last) last=file.pathname;
    }
    if (page.hasMore && !page.cursor) throw Error("cursor_missing");
    cursor=page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return last ? readKey(last) : null;
}

async function main() {
  const [mode,dir]=process.argv.slice(2);
  if (!dir || !["read","write","pull"].includes(mode)) throw Error("arguments");
  await mkdir(dir,{recursive:true,mode:0o700});
  const save = (name:string,data:string) => writeFile(path.join(dir,name),data,{mode:0o600,flag:"wx"});
  const prior=await latest();
  const prev=prior ? decodeAudit(prior) : null;
  if (mode==="pull") {
    if (!prev) throw Error("empty");
    await save("Verification brief.md",prev.report);
    await save("Verification.json",JSON.stringify(prev,null,2));
    console.log("Private verification snapshot confirmed.");
    return;
  }
  const live=JSON.parse(await readFile(path.join(dir,"live.json"),"utf8"));
  if (mode==="read") {
    const started=Date.now(), day=dayAt(new Date(started));
    if (prev && (prev.started>=started || Date.parse(prev.createdAt)>Date.parse(live.createdAt))) throw Error("regression");
    await save("verification-state.json",JSON.stringify({
      started, day, parent:prior ? digest(prior) : null, previous:prev,
    }));
    if (prev && prev.day===day && prev.release===live.id && prev.revision===process.env.GITHUB_SHA && prev.held.length===0 &&
        prev.agents?.verification?.status==="checked" && prev.agents?.engineering?.status!=="unavailable" &&
        !prev.agents?.engineering?.tickets?.some((ticket:{code:string})=>ticket.code==="integrity"))
      await save("verification-complete",day);
    return;
  }
  const data=gzipSync(await readFile(path.join(dir,"verification.json")));
  const key=transition(prior,data,live);
  const row=decodeAudit(data);
  if (row.revision!==process.env.GITHUB_SHA || row.run!==process.env.GITHUB_RUN_ID ||
      row.started>Date.now() || Date.now()-row.started>3600000) throw Error("wrong_run");
  await put(key,data,{access:"private",addRandomSuffix:false,allowOverwrite:false,
    contentType:"application/octet-stream",abortSignal:AbortSignal.timeout(30000)});
  await confirm(async()=>digest(await readKey(key))===digest(data));
  console.log("Verified private investigation snapshot and brief. Open items / held checks",row.issues.length,row.held.length);
  if (row.held.length) {
    await writeFile(path.join(dir,"verification-held"),"review",{flag:"wx",mode:0o600});
  }
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(()=>{ console.error("Private verification checkpoint failed.");process.exitCode=1; });
}
