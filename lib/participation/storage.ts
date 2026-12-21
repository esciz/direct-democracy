import { get, list, put } from "@vercel/blob";
import { privateBlobForUpdate } from "../private-blob";
import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

const cloud = Boolean(process.env.VERCEL_ENV || process.env.VERCEL);
const root = join(process.cwd(), ".local", "participation");
function filename(key: string) {
  if (!/^[a-z0-9-]{1,150}$/.test(key)) throw new Error("invalid_collection");
  return key + ".json";
}
const remote = (key: string) => "participation/" + (process.env.VERCEL_ENV || "hosted") + "/" + filename(key);

async function load<T>(key: string, empty: () => T): Promise<{ value: T; etag?: string }> {
  if (!cloud) {
    try {
      return { value: JSON.parse(await readFile(join(root, filename(key)), "utf8")) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { value: empty() };
    }
  }
  // Private membership changes must be visible before any audience check.
  const data = await get(remote(key), { access: "private", useCache: false, abortSignal: AbortSignal.timeout(5000) });
  if (!data) return { value: empty() };
  if (data.statusCode !== 200 || !data.blob.etag) throw new Error("read_unavailable");
  return { value: await new Response(data.stream).json(), etag: data.blob.etag };
}

export async function readCollection<T>(key: string, empty: () => T) {
  return (await load(key, empty)).value;
}

// Mutate the freshly read data in place. A concurrent change must never be
// overwritten by a stale permission check or a retry of the original input.
export async function changeCollection<T, R>(key: string, empty: () => T, update: (data: T) => R): Promise<R> {
  const file = join(root, filename(key));
  if (!cloud) await mkdir(root, { recursive: true });
  const lock = cloud ? null : await open(file + ".lock", "wx");
  try {
    const current = cloud ? await privateBlobForUpdate(remote(key)) : null;
    const value: T = !cloud ? (await load(key, empty)).value :
      current ? await new Response(current.stream).json() : empty();
    const etag = current?.etag;
    const result = await update(value);
    const body = JSON.stringify(value);
    if (Buffer.byteLength(body) > 8_000_000) throw new Error("collection_full");
    if (cloud) {
      await put(remote(key), body, {
        access: "private", contentType: "application/json", addRandomSuffix: false,
        abortSignal: AbortSignal.timeout(8000),
        ...(etag ? { ifMatch: etag, allowOverwrite: true } : { allowOverwrite: false }),
      });
    } else {
      const temp = file + "." + randomUUID();
      await writeFile(temp, body, { mode: 0o600 });
      await rename(temp, file);
    }
    return result;
  } finally {
    if (lock) { await lock.close(); await unlink(file + ".lock"); }
  }
}

// Enumerate only existing forum files in this environment. A new community
// is picked up on its first discussion without scanning every possible place.
export async function forumKeys(): Promise<string[]> {
  let files: string[] = [];
  if (!cloud) {
    files = await readdir(root).catch(error => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  } else {
    const folder = remote("forum").slice(0, -"forum.json".length);
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: folder + "forum-", cursor, abortSignal: AbortSignal.timeout(5000) });
      for (const blob of page.blobs) files.push(blob.pathname.slice(folder.length));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return [...new Set(files.flatMap(file => /^forum-[a-z0-9-]+\.json$/.test(file) ? [file.slice(6, -5)] : []))];
}
