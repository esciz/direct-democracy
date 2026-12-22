/** Offline tests only. All private-store operations use temporary in-memory data. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { dayAt } from "./store";
import { checkpoint, type PrivateStore, validateState } from "./quarter-store";

class FakeStore implements PrivateStore {
  files = new Map<string,Buffer>();
  async keys() {
    return Array.from(this.files.keys()).filter(k=>k.startsWith("civic-research/v1/quarters/")).reverse();
  }
  async read(key:string) {return this.files.get(key) ?? null;}
  async create(key:string,bytes:Buffer) {
    if (this.files.has(key)) throw Error("already_exists");
    this.files.set(key,Buffer.from(bytes));
  }
}
const today = dayAt(new Date("2026-12-23T07:59:59Z"));
const next = dayAt(new Date("2026-12-23T08:00:00Z"));
const seed = Buffer.from('{"example":true}\n');
const pin = createHash("sha256").update(seed).digest("hex");
const pack = (day:string, extra:object={}) => Buffer.from(JSON.stringify({
  version:1, day, summary:{}, inventory:[], history:{}, review:{}, ...extra,
}));
const fresh = (dir:string) => mkdtemp(path.join(dir,"case-"));

async function test(parent:string) {
  assert.equal(today,"2026-12-22");
  assert.equal(next,"2026-12-23");
  for (const change of [{version:2},{summary:[]},{inventory:{}},{history:null},{review:1},{day:next}])
    assert.throws(()=>validateState(pack(today,change),today));
  assert.throws(()=>validateState(pack("2026-11-31"),"2026-11-31"));
  assert.throws(()=>validateState(Buffer.alloc(5*1024*1024+1),today),/size/);

  const db = new FakeStore();
  const check = (mode:string,dir:string,day=today,digest:string|undefined=pin) =>
    checkpoint(mode,dir,digest,db,day,[0,0]);
  const source = await fresh(parent);
  await writeFile(path.join(source,"seed.json"),seed);
  await assert.rejects(check("seed",source,today,"f".repeat(64)),/seed_changed/);
  await assert.rejects(check("seed",source,today,"../escape"),/seed_digest/);
  await assert.rejects(check("read",await fresh(parent)),/missing_seed/);
  assert.equal(db.files.size,0);
  await check("seed",source);
  await check("seed",source);
  const reference = await fresh(parent);
  await check("reference",reference);
  assert.deepEqual(await readFile(path.join(reference,"reference.json")),seed);
  assert.equal((await stat(path.join(reference,"reference.json"))).mode & 0o777,0o600);
  await assert.rejects(check("reference",reference),/EEXIST/);
  const seedKey = "civic-research/v1/quarters-seed/"+pin+".json.gz";
  assert.equal(db.files.size,1);
  db.files.set(seedKey,gzipSync("{}"));
  await assert.rejects(check("reference",await fresh(parent)),/seed_changed/);
  await assert.rejects(check("seed",source),/seed_changed/);
  await assert.rejects(check("read",await fresh(parent)),/seed_changed/);
  db.files.set(seedKey,gzipSync(seed));

  const dir = await fresh(parent), stale = await fresh(parent);
  for (const d of [dir,stale]) {
    await check("read",d);
    assert.deepEqual(await readFile(path.join(d,"seed.json")),seed);
    assert.equal((await stat(path.join(d,"seed.json"))).mode & 0o777,0o600);
    await assert.rejects(stat(path.join(d,"quarters-complete")),/ENOENT/);
    await assert.rejects(stat(path.join(d,"prior-quarters.json")),/ENOENT/);
    await writeFile(path.join(d,"quarters.json"),pack(today));
  }
  assert.equal(db.files.size,1);
  await assert.rejects(check("write",dir,next),/stale_writer/);
  await writeFile(path.join(dir,"seed.json"),"{}");
  await assert.rejects(check("write",dir),/seed_changed/);
  await writeFile(path.join(dir,"seed.json"),seed);
  await checkpoint("write",dir,undefined,db,today,[0]);
  await assert.rejects(check("write",stale),/stale_writer/);

  const skip = await fresh(parent);
  await check("read",skip);
  assert.equal(await readFile(path.join(skip,"quarters-complete"),"utf8"),today);
  assert.deepEqual(await readFile(path.join(skip,"prior-quarters.json")),pack(today));
  await assert.rejects(stat(path.join(skip,"seed.json")),/ENOENT/);
  await assert.rejects(check("read",await fresh(parent),"2026-12-21"),/invalid_day/);
  const tomorrow = await fresh(parent);
  await check("read",tomorrow,next);
  await writeFile(path.join(tomorrow,"quarters.json"),pack(next));
  assert.deepEqual(await readFile(path.join(tomorrow,"prior-quarters.json")),pack(today));
  await writeFile(path.join(tomorrow,"prior-quarters.json"),pack(today,{changed:true}));
  await assert.rejects(check("write",tomorrow,next),/parent_changed/);
  await writeFile(path.join(tomorrow,"prior-quarters.json"),pack(today));
  await check("write",tomorrow,next);
  const recovered=await fresh(parent);
  await check("read",recovered,next);
  assert.deepEqual(await readFile(path.join(recovered,"prior-quarters.json")),pack(next));

  const saved = new Map(db.files);
  for (const name of Array.from(saved.keys()).filter(k=>k!==seedKey)) {
    db.files.delete(name);
    await assert.rejects(check("read",await fresh(parent),next));
    db.files=new Map(saved);
  }
  const second = "civic-research/v1/quarters/"+next+".json.gz";
  db.files.set(second,gzipSync(pack(next,{changed:true})));
  await assert.rejects(check("read",await fresh(parent),next),/changed_checkpoint/);
  db.files=new Map(saved);
  for (const key of await db.keys()) db.files.delete(key);
  await assert.rejects(check("read",await fresh(parent),next),/incomplete_history/);
  db.files=new Map(saved);
  db.files.set("civic-research/v1/quarters/other.json",Buffer.from("ignored"));
  await assert.rejects(check("read",await fresh(parent),next),/invalid_day/);

  const plain = new FakeStore(), desk = await fresh(parent);
  await checkpoint("read",desk,undefined,plain,today,[0]);
  await symlink(path.join(source,"seed.json"),path.join(desk,"quarters.json"));
  await assert.rejects(checkpoint("write",desk,undefined,plain,today,[0]),/ELOOP/);
  assert.equal(plain.files.size,0);
  await rm(path.join(desk,"quarters.json"));
  await writeFile(path.join(desk,"quarters.json"),pack(today));
  plain.read=async () => null;
  await assert.rejects(checkpoint("write",desk,undefined,plain,today,[0,0]),/readback_mismatch/);
  assert.equal(plain.files.size,1); // Retries only re-read the first immutable upload.
}

async function main() {
  const tmp = await mkdtemp(path.join(os.tmpdir(),"quarter-store-test-"));
  try {
    await test(tmp);
    console.log("Private quarter checkpoint tests passed.");
  } finally {
    await rm(tmp,{recursive:true,force:true});
  }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
