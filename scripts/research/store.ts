/** Private, immutable daily checkpoints. No public artifacts or production release keys. */
import { get, list, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const prefix = "civic-research/v1/";
const initial = prefix + "bootstrap.json.gz";
const dated = /^civic-research\/v1\/days\/\d{4}-\d{2}-\d{2}\.json\.gz$/;
const options = () => ({ access:"private" as const, abortSignal:AbortSignal.timeout(30000) });
const sha = (b:Buffer) => createHash("sha256").update(b).digest("hex");

export function dayAt(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone:"America/Los_Angeles" }).format(now);
}
export function decode(bytes:Buffer) {
  const state = JSON.parse(gunzipSync(bytes, { maxOutputLength: 32*1024*1024 }).toString("utf8"));
  if (state?.version !== 1 || !Array.isArray(state.history) || !state.watches ||
      typeof state.watches !== "object" || !state.first || !state.signatures ||
      (state.day && !/^\d{4}-\d{2}-\d{2}$/.test(state.day))) throw Error("invalid_state");
  return state;
}
async function latestKey() {
  let key = initial, cursor:string|undefined;
  do {
    const res = await list({prefix:prefix+"days/",limit:1000,cursor,abortSignal:AbortSignal.timeout(30000)});
    for (const item of res.blobs) {
      if (!dated.test(item.pathname)) throw Error("unexpected_checkpoint");
      if (item.pathname > key) key = item.pathname;
    }
    if (res.hasMore && !res.cursor) throw Error("cursor_missing");
    cursor = res.hasMore ? res.cursor : undefined;
  } while (cursor);
  return key;
}
async function readBytes(key:string) {
  if (key !== initial && !dated.test(key)) throw Error("invalid_path");
  const b = await get(key,{...options(),useCache:false});
  if (!b || b.statusCode !== 200 || !b.stream || b.blob.size>16*1024*1024) throw Error("missing_state");
  const bytes = Buffer.from(await new Response(b.stream).arrayBuffer());
  const value = decode(bytes);
  if (key!==initial && key!==prefix+"days/"+value.day+".json.gz") throw Error("date_mismatch");
  return {bytes,value};
}
// The read replica can still have the earlier 404 immediately after a create.
// Retry reads only. A persistent mismatch must still fail the job.
export async function confirm(read:()=>Promise<boolean>, delays=[0,800,2200,5000,12000]) {
  for (const delay of delays) {
    if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
    try { if (await read()) return; } catch { /* keep the final error independent of object contents */ }
  }
  throw Error("readback_mismatch");
}
async function persist(key:string,bytes:Buffer) {
  if (key !== initial && !dated.test(key)) throw Error("invalid_path");
  await put(key,bytes,{...options(),addRandomSuffix:false,allowOverwrite:false,contentType:"application/octet-stream"});
  await confirm(async()=>sha((await readBytes(key)).bytes)===sha(bytes));
}
export function validateNext(prev:ReturnType<typeof decode>, next:ReturnType<typeof decode>, day:string) {
  if (next.day!==day || (prev.day && prev.day>=day) || !next.report ||
      !/^[0-9a-f]{64}$/.test(next.release) || !next.results?.length ||
      next.history.length < prev.history.length ||
      JSON.stringify(prev.history)!==JSON.stringify(next.history.slice(0,prev.history.length))) throw Error("invalid_transition");
}
async function saveBrief(value:ReturnType<typeof decode>, fresh=false) {
  if (!value.day || !value.report) throw Error("missing_brief");
  const key = prefix+"briefs/"+value.day+".md";
  if (fresh || !(await get(key,{...options(),useCache:false}))) {
    await put(key, value.report, {...options(), addRandomSuffix:false,allowOverwrite:false,contentType:"text/markdown; charset=utf-8"});
  }
  await confirm(async()=>{
    const saved = await get(key,{...options(),useCache:false});
    return saved?.statusCode===200 && await new Response(saved.stream).text()===value.report;
  });
}
async function main() {
  const [mode,dir] = process.argv.slice(2);
  if (!dir || !["init","read","write","pull"].includes(mode)) throw Error("arguments");
  await mkdir(dir,{recursive:true,mode:0o700});
  const local = (name:string) => path.join(dir,name);
  const last = await latestKey();
  if (mode==="init") {
    if (last!==initial || await get(initial,{...options(),useCache:false})) throw Error("already_initialized");
    const bytes = gzipSync(await readFile(local("initial.json")));
    if (decode(bytes).day) throw Error("invalid_seed");
    await persist(initial,bytes);
    console.log("Private research baseline stored and read back.");
    return;
  }
  const {bytes,value} = await readBytes(last);
  if (mode==="pull") {
    if (!value.day || !value.report) throw Error("no_cloud_report");
    await writeFile(local("Cloud research.md"),value.report,{mode:0o600});
    await writeFile(local("last-cloud-run.json"),JSON.stringify({day:value.day,release:value.release,
      run:value.run,metrics:value.metrics,results:value.results,agents:value.agents},null,2),{mode:0o600});
    console.log("Read verified private report",value.day);
    return;
  }
  const day=dayAt();
  if (mode==="read") {
    if (value.day>day) throw Error("future_checkpoint");
    await writeFile(local("state.json"),JSON.stringify({...value,base:sha(bytes),today:day}),{mode:0o600,flag:"wx"});
    if (value.day) await saveBrief(value);
    if (value.day===day) await writeFile(local("complete"),day,{flag:"wx"});
    console.log(value.day===day?"Daily batch already complete.":"Loaded private research history.");
    return;
  }
  const next = gzipSync(await readFile(local("next.json")));
  const row = decode(next);
  if (row.base!==sha(bytes)) throw Error("concurrent_change");
  validateNext(value,row,day);
  await persist(prefix+"days/"+day+".json.gz",next);
  await saveBrief(row,true);
  console.log("Private research checkpoint saved and verified.");
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch((err:unknown)=>{
    const code = err instanceof Error ? err.message : "";
    const known = ["invalid_state","readback_mismatch","invalid_transition","concurrent_change","missing_state","date_mismatch","no_cloud_report"];
    console.error("Private checkpoint operation failed.", known.includes(code) ? code : "Check storage availability and access.");
    process.exitCode=1;
  });
}
