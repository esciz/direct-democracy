import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { archiveGet } from "../../lib/dataops/archive-store";
import type { ArtifactEntry } from "../../lib/dataops/artifact-policy";
import { mapBounded, readManifest } from "../../lib/dataops/blob-checkpoint";

const endpoint = "https://www.directyourdemocracy.com/api/data-release";
const digest = /^[0-9a-f]{64}$/;
const MiB = 1024 * 1024;
export const publicFiles = [
  "events-runtime.json", "public-meeting-bodies.json", "public-meeting-items-runtime.json",
  "nevada-financial-coverage.json", "nevada-financial-records-runtime.json",
  "upcoming-meeting-coverage-audit.json", "nevada-jurisdiction-meeting-coverage.json",
];

async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number) {
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw new Error("input_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function verified(entry: ArtifactEntry, get: typeof archiveGet) {
  const result = await get(entry.objectKey, { access: "private", useCache: false, abortSignal: AbortSignal.timeout(60_000) });
  if (result?.statusCode !== 200 || !result.stream) throw new Error("archive_input_unavailable");
  const bytes = await boundedBytes(result.stream, entry.bytes);
  if (bytes.length !== entry.bytes || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) {
    throw new Error("archive_input_mismatch");
  }
  return bytes;
}

async function outputDirectory(directory: string) {
  const target = path.resolve(directory);
  // Keep the researcher out of the application's generated data even through a directory alias.
  const generated = path.resolve("data/generated");
  const check = (p: string) => {
    if (p === generated || p.startsWith(generated + path.sep)) throw new Error("research_requires_scratch_directory");
  };
  check(target);
  let ancestor = target;
  while (true) {
    try {
      check(path.resolve(await realpath(ancestor), path.relative(ancestor, target)));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      ancestor = path.dirname(ancestor);
    }
  }
  await mkdir(target, { recursive: true, mode: 0o700 });
  return target;
}

export async function releaseInputs(directory: string, get = archiveGet, fetchLive = fetch) {
  const dir = await outputDirectory(directory);
  const response = await fetchLive(endpoint, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (response.status !== 200 || !response.body) throw new Error("live_release_unavailable");
  const live = JSON.parse((await boundedBytes(response.body, 64 * 1024)).toString("utf8"));
  if (typeof live?.id !== "string" || !digest.test(live.id)) throw new Error("invalid_live_id");
  const release = await readManifest("release", live.id, get);
  if (!release) throw new Error("live_release_missing");
  const { id, createdAt, sourceCommit, metrics, coverageComplete } = release;
  const provenance = { id, createdAt, sourceCommit, metrics, coverageComplete };
  if (!isDeepStrictEqual(provenance, live)) throw new Error("live_provenance_mismatch");
  const entries = publicFiles.map(name => {
    const entry = release.files.find(f => f.path === "data/generated/" + name);
    if (!entry || !entry.bytes || entry.bytes > 128 * MiB) throw new Error("missing_or_oversized_release_input");
    return { entry, name };
  });
  if (entries.reduce((total, row) => total + row.entry.bytes, 0) > 320 * MiB) throw new Error("release_inputs_too_large");

  // Fresh scratch directory per run. Only a complete input set receives the live.json marker.
  const stage = await mkdtemp(path.join(dir, ".inputs-"));
  try {
    await mapBounded(entries, 2, async ({ entry, name }) => {
      const bytes = await verified(entry, get);
      JSON.parse(bytes.toString("utf8"));
      await writeFile(path.join(stage, name), bytes, { mode: 0o600 });
    });
    await writeFile(path.join(stage, "live.json"), JSON.stringify(provenance), { mode: 0o600 });
    for (const name of [...publicFiles, "live.json"]) await rename(path.join(stage, name), path.join(dir, name));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function documentInputs(directory: string, get = archiveGet) {
  const dir = await outputDirectory(directory);
  const file = path.join(dir, "requests.json");
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 64 * 1024) throw new Error("invalid_requests_file");
  const requests: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!Array.isArray(requests) || requests.some(h => typeof h !== "string" || !digest.test(h))) {
    throw new Error("invalid_document_requests");
  }
  if (!requests.length) return 0;
  const manifest = await readManifest("worker", "latest", get);
  if (!manifest) return 0;
  const available = new Map(manifest.files.filter(f => /\.pdf$/i.test(f.path) && f.bytes > 0 && f.bytes <= 40 * MiB)
    .map(f => [f.sha256, f]));
  const selected = [...new Set<string>(requests)].filter(h => available.has(h)).slice(0, 10);
  const results = await mapBounded(selected, 2, async sha => {
    // Missing, expired or corrupt optional evidence cannot become a verified source.
    const bytes = await verified(available.get(sha)!, get).catch(() => null);
    if (!bytes || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") return false;
    await writeFile(path.join(dir, sha + ".pdf"), bytes, { mode: 0o600, flag: "wx" });
    return true;
  });
  return results.filter(Boolean).length;
}

async function main() {
  const [directory, mode] = process.argv.slice(2);
  if (!directory || process.argv.length > 4 || (mode !== undefined && mode !== "docs")) throw new Error("invalid_arguments");
  if (mode === "docs") console.log("Verified source PDFs", await documentInputs(directory));
  else await releaseInputs(directory);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error("Research input verification failed."); process.exitCode = 1; });
}
