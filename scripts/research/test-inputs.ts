import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { archiveGet } from "../../lib/dataops/archive-store";
import { civicManifestId, REQUIRED_RELEASE_FILES, type ArtifactEntry, type CivicManifest } from "../../lib/dataops/artifact-policy";
import { documentInputs, publicFiles, releaseInputs } from "./inputs";

const objects = new Map<string, string>();
const reads: string[] = [];
const get: typeof archiveGet = async (key, options) => {
  assert.equal(options.access, "private");
  assert.equal(options.useCache, false);
  assert.ok(options.abortSignal);
  reads.push(key);
  const value = objects.get(key);
  return value === undefined ? null : { statusCode: 200, stream: new Response(value).body };
};

function object(name: string, body: string): ArtifactEntry {
  const sha256 = createHash("sha256").update(body).digest("hex");
  const objectKey = "civic-data/objects/" + sha256;
  objects.set(objectKey, body);
  return { path: name, sha256, objectKey, bytes: Buffer.byteLength(body) };
}

function manifest(kind: CivicManifest["kind"], files: ArtifactEntry[]) {
  const value = {
    schemaVersion: 1 as const, kind, createdAt: "2026-12-19T00:00:00Z", sourceCommit: "a".repeat(40),
    files, metrics: { meetings: 5 }, coverageComplete: false,
  };
  const id = civicManifestId(value);
  objects.set("civic-data/" + kind + "/" + (kind === "worker" ? "latest" : id) + ".json", JSON.stringify({ ...value, id }));
  const { createdAt, sourceCommit, metrics, coverageComplete } = value;
  return { id, createdAt, sourceCommit, metrics, coverageComplete };
}

async function test(dir: string) {
  const names = new Set([...REQUIRED_RELEASE_FILES, ...publicFiles.map(name => "data/generated/" + name)]);
  const rows = [...names].map(name => object(name, JSON.stringify([name])));
  const live = manifest("release", rows);
  const fetchLive: typeof fetch = async (url, options) => {
    assert.equal(url, "https://www.directyourdemocracy.com/api/data-release");
    assert.ok(options?.signal);
    assert.equal(options.redirect, "error");
    return Response.json(live);
  };
  await releaseInputs(dir, get, fetchLive);
  assert.equal(reads[0], "civic-data/release/" + live.id + ".json");
  assert.equal(reads.length, publicFiles.length + 1);
  assert.deepEqual((await readdir(dir)).sort(), [...publicFiles, "live.json"].sort());
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, "live.json"), "utf8")), live);
  for (const name of publicFiles) assert.deepEqual(JSON.parse(await readFile(path.join(dir, name), "utf8")), ["data/generated/" + name]);

  const failed = path.join(dir, "failed");
  await assert.rejects(releaseInputs(failed, get, async () => Response.json({ ...live, coverageComplete: true })), /mismatch/);
  await assert.rejects(releaseInputs(failed, get, async () => Response.json({ ...live, id: "latest" })), /invalid_live_id/);
  const absent = manifest("release", rows.filter(f => !f.path.endsWith("/public-meeting-bodies.json")));
  await assert.rejects(releaseInputs(failed, get, async () => Response.json(absent)), /missing_or_oversized/);
  const row = rows.find(f => f.path.endsWith("/events-runtime.json"))!;
  objects.set(row.objectKey, "x".repeat(row.bytes));
  await assert.rejects(releaseInputs(failed, get, fetchLive), /mismatch/);
  objects.set(row.objectKey, "x".repeat(row.bytes + 1));
  await assert.rejects(releaseInputs(failed, get, fetchLive), /too_large/);
  assert.deepEqual(await readdir(failed), []);

  const requests = (values: string[]) => writeFile(path.join(dir, "requests.json"), JSON.stringify(values));
  const docs = Array.from({ length: 12 }, (_, i) => object("data/generated/public-meeting-document-cache/" + i + ".pdf", "%PDF-" + i));
  const fake = object("data/generated/public-meeting-document-cache/wrong.pdf", "<html>");
  manifest("worker", [...docs, fake]);
  await requests(["../bad"]);
  await assert.rejects(documentInputs(dir, get), /invalid_document_requests/);
  await requests([]);
  assert.equal(await documentInputs(dir, get), 0);
  await requests(["f".repeat(64), fake.sha256, ...docs.flatMap(f => [f.sha256, f.sha256])]);
  objects.delete(docs[0].objectKey);
  objects.set(docs[1].objectKey, "%PDF-x");
  reads.length = 0;
  assert.equal(await documentInputs(dir, get), 7);
  assert.equal(reads.length, 11);
  assert.equal(new Set(reads).size, 11);
  const pdfs = (await readdir(dir)).filter(file => file.endsWith(".pdf"));
  assert.deepEqual(pdfs.sort(), docs.slice(2, 9).map(f => f.sha256 + ".pdf").sort());
  for (const pdf of pdfs) assert.equal(createHash("sha256").update(await readFile(path.join(dir, pdf))).digest("hex") + ".pdf", pdf);
}

async function main() {
  const dir = await mkdtemp(path.join(tmpdir(), "research-test-"));
  try { await test(dir); }
  finally { await rm(dir, { recursive: true, force: true }); }
  console.log("Research release and PDF verification passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
