/** Private daily checkpoints. Never attach these files to a release or an Actions artifact. */
import { get, list, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { confirm, dayAt } from "./store";

const root = "civic-research/v1/quarters/";
const established = "civic-research/v1/quarters-established";
const max = 5 * 1024 * 1024;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const encode = (value: unknown) => Buffer.from(JSON.stringify(value));
const isObject = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);
const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day;

function parse(raw: Buffer) {
  if (!raw.length || raw.length > max) throw Error("size");
  const value = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(raw));
  if (!isObject(value)) throw Error("object");
  return value;
}

export function validateState(raw: Buffer, day: string) {
  const row = parse(raw);
  if (row.version !== 1 || !validDay(day) || row.day !== day || !isObject(row.summary) ||
      !Array.isArray(row.inventory) || !isObject(row.history) || !isObject(row.review))
    throw Error("invalid_state");
}

export interface PrivateStore {
  keys(): Promise<string[]>;
  read(key: string): Promise<Buffer | null>;
  create(key: string, bytes: Buffer): Promise<void>;
}

const timeout = () => AbortSignal.timeout(30000);
const blob: PrivateStore = {
  async keys() {
    const names: string[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await list({prefix:root, cursor, limit:1000, abortSignal:timeout()});
      for (const row of page.blobs) names.push(row.pathname);
      if (!page.hasMore) break;
      if (!page.cursor || seen.has(page.cursor)) throw Error("pagination");
      seen.add(page.cursor);
      cursor = page.cursor;
    } while (cursor);
    return names;
  },
  async read(key) {
    const obj = await get(key, {access:"private", useCache:false, abortSignal:timeout()});
    if (obj === null) return null;
    // Leave a small allowance for an incompressible gzip stream.
    if (obj.statusCode !== 200 || obj.blob.pathname !== key || !Number.isSafeInteger(obj.blob.size) ||
        obj.blob.size > max + 65536) throw Error("invalid_blob");
    const reader = obj.stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max + 65536) {
        await reader.cancel();
        throw Error("size");
      }
      chunks.push(value);
    }
    // Some origin responses omit Content-Length. Their SDK size is zero.
    if (!total || (obj.blob.size && total !== obj.blob.size)) throw Error("truncated");
    return Buffer.concat(chunks,total);
  },
  async create(key, bytes) {
    await put(key, bytes, {access:"private", addRandomSuffix:false, allowOverwrite:false,
      contentType:"application/octet-stream", abortSignal:timeout()});
  },
};

async function persist(store: PrivateStore, key: string, bytes: Buffer, delays?: number[]) {
  await store.create(key, bytes);
  await confirm(async () => (await store.read(key))?.equals(bytes) === true, delays);
}

async function local(file: string) {
  const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > max) throw Error("invalid_file");
    const raw = await fd.readFile();
    if (raw.length !== stat.size) throw Error("truncated");
    return raw;
  } finally { await fd.close(); }
}

function seedPath(digest: string) {
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)) throw Error("seed_digest");
  return "civic-research/v1/quarters-seed/" + digest + ".json.gz";
}

function verifySeed(bytes: Buffer | null, digest: string) {
  if (!bytes) throw Error("missing_seed");
  const raw = gunzipSync(bytes, {maxOutputLength:max});
  if (sha(raw) !== digest) throw Error("seed_changed");
  parse(raw);
  return raw;
}

// A receipt seals the exact compressed bytes, pinned seed and all preceding receipt names.
// If an upload is interrupted between objects, hold for inspection instead of replacing it.
function receipt(day:string, digest:string, seed:string|null, earlier:string[]) {
  return encode({version:1, day, digest, seed, previous:sha(encode(earlier))});
}

async function latest(store: PrivateStore, today: string) {
  const [keys, first] = await Promise.all([store.keys(), store.read(established)]);
  if (!keys.length && first === null) return null;
  const days: string[] = [], receipts: string[] = [];
  for (const key of keys.sort()) {
    if (!key.startsWith(root)) throw Error("unexpected_key");
    const suffix = key.slice(root.length);
    const m = /^(\d{4}-\d{2}-\d{2})(?:\.json\.gz|-([0-9a-f]{64})\.ok)$/.exec(suffix);
    if (!m || !validDay(m[1]) || m[1] > today) throw Error("invalid_day");
    if (m[2]) receipts.push(suffix);
    else days.push(m[1]);
  }
  if (!days.length || days.length !== receipts.length || new Set(days).size !== days.length ||
      days.some((d,i) => !receipts[i].startsWith(d+"-")) ||
      !first?.equals(Buffer.from(receipts[0]))) throw Error("incomplete_history");
  const day = days[days.length-1], name = receipts[receipts.length-1];
  const [packed, seal] = await Promise.all([
    store.read(root + day + ".json.gz"), store.read(root + name)
  ]);
  if (!packed || !seal) throw Error("missing_checkpoint");
  const digest = sha(packed);
  const seed = parse(seal).seed;
  if (seed !== null) seedPath(seed);
  if (name !== day+"-"+digest+".ok" || !seal.equals(receipt(day,digest,seed,receipts.slice(0,-1))))
    throw Error("changed_checkpoint");
  const raw = gunzipSync(packed, {maxOutputLength:max});
  validateState(raw, day);
  return {day, raw, receipts, digest};
}

export async function checkpoint(mode: string, dir: string, pin?: string,
    store: PrivateStore=blob, today=dayAt(), delays?: number[]) {
  if (!["seed","read","write","reference"].includes(mode) || !dir || !validDay(today)) throw Error("arguments");
  if (pin !== undefined) seedPath(pin);
  await mkdir(dir, {recursive:true,mode:0o700});
  const info = await lstat(dir);
  if (!info.isDirectory() || (info.mode & 0o077)) throw Error("private_scratch_required");
  const file = (name:string) => path.join(dir, name);
  const save = (name:string, raw:Buffer|string) =>
    writeFile(file(name),raw,{flag:"wx",mode:0o600});

  if (mode === "reference") {
    if (!pin) throw Error("seed_digest");
    await save("reference.json",verifySeed(await store.read(seedPath(pin)),pin));
    return "Private reference read and verified.";
  }
  if (mode === "seed") {
    if (!pin) throw Error("seed_digest");
    const raw = await local(file("seed.json"));
    parse(raw);
    if (sha(raw) !== pin) throw Error("seed_changed");
    const key = seedPath(pin);
    const present = await store.read(key);
    if (!present) await persist(store,key,gzipSync(raw),delays);
    verifySeed(present ?? await store.read(key),pin);
    return "Private quarter seed verified.";
  }

  const prior = await latest(store,today);
  const expected = {day:today, parent:prior?.digest ?? null};
  if (mode === "read") {
    if (prior) await save("prior-quarters.json",prior.raw);
    if (prior?.day === today) {
      await save("quarters-complete",today);
      return "Private quarter check already complete.";
    }
    if (pin) await save("seed.json",verifySeed(await store.read(seedPath(pin)),pin));
    await save("quarters-parent.json",encode({...expected, seed:pin ?? null}));
    return "Private quarter inputs checked.";
  }

  const marker = parse(await local(file("quarters-parent.json")));
  if (prior?.day === today || marker.day !== today || marker.parent !== expected.parent ||
      (pin !== undefined && pin !== marker.seed)) throw Error("stale_writer");
  if (prior && !(await local(file("prior-quarters.json"))).equals(prior.raw)) throw Error("parent_changed");
  if (marker.seed !== null) {
    const seed = verifySeed(await store.read(seedPath(marker.seed)),marker.seed);
    if (!(await local(file("seed.json"))).equals(seed)) throw Error("seed_changed");
  }
  const raw = await local(file("quarters.json"));
  validateState(raw,today);
  const packed = gzipSync(raw), digest = sha(packed);
  const name = today+"-"+digest+".ok";
  await persist(store,root + today + ".json.gz",packed,delays);
  await persist(store,root + name,receipt(today,digest,marker.seed,prior?.receipts ?? []),delays);
  if (!prior) await persist(store,established,Buffer.from(name),delays);
  await confirm(async () => (await latest(store,today))?.raw.equals(raw) === true,delays);
  return "Private quarter checkpoint saved and read back.";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode,dir,pin] = process.argv.slice(2);
  checkpoint(mode,dir,pin).then(status=>console.log(status)).catch(()=>{
    console.error("Private quarter checkpoint failed.");
    process.exitCode=1;
  });
}
