import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { recordDocumentAttempt, selectDocumentRefreshBatch } from "@/lib/public-meetings/lifecycle";
import { isDocumentErrorPage, readBoundedDocumentBody, retryAfterDate, validatedDocumentType } from "@/lib/public-meetings/document-download";

async function main() {
  const bytes = await readBoundedDocumentBody(new Response("minutes"), 7, new AbortController().signal);
  assert.equal(bytes.toString(), "minutes");
  await assert.rejects(readBoundedDocumentBody(new Response("minutes", { headers: { "content-length": "90000000" } }), 10, new AbortController().signal), /download_size_limit_exceeded/);
  let oversizeCancelled = false;
  const oversized = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(6)); controller.enqueue(new Uint8Array(6)); }, cancel() { oversizeCancelled = true; } });
  await assert.rejects(readBoundedDocumentBody(new Response(oversized), 10, new AbortController().signal), /download_size_limit_exceeded/);
  assert.equal(oversizeCancelled, true, "Chunked downloads must cancel immediately when the byte budget is exceeded");
  let timeoutCancelled = false;
  const hanging = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(2)); }, cancel() { timeoutCancelled = true; } });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20);
  const started = Date.now();
  try { await assert.rejects(readBoundedDocumentBody(new Response(hanging), 10, abort.signal), /download_timeout_or_aborted/); }
  finally { clearTimeout(timer); }
  assert.ok(Date.now() - started < 1000, "A stalled response body must be bounded independently of response headers");
  assert.equal(timeoutCancelled, true);
  const alreadyAborted = new AbortController(); alreadyAborted.abort();
  await assert.rejects(readBoundedDocumentBody(new Response("late"), 10, alreadyAborted.signal), /download_timeout_or_aborted/);
  await assert.rejects(readBoundedDocumentBody(new Response("partial", { headers: { "content-length": "10" } }), 20, new AbortController().signal), /download_content_length_mismatch/);
  assert.equal(isDocumentErrorPage(Buffer.from("Public comment is required. A login is optional.")), false);
  assert.equal(isDocumentErrorPage(Buffer.from("<html><title>Request blocked</title>")), true);
  assert.throws(() => validatedDocumentType(Buffer.from("<title>Downloading, Please wait...</title>"), "https://example.gov/download", "text/html"), /challenge_or_error/);
  assert.throws(() => validatedDocumentType(Buffer.from("%PDF-1.5 partial"), "https://example.gov/agenda", "application/pdf"), /incomplete_pdf/);
  assert.throws(() => validatedDocumentType(Buffer.from("<html>%PDF-1.5 fake %%EOF"), "https://example.gov/agenda.pdf", null), /expected_pdf/);
  assert.throws(() => validatedDocumentType(Buffer.from("<html>Expired</html>"), "https://example.gov/agenda", "text/html", "application/pdf"), /expected_pdf/);
  assert.equal(retryAfterDate(new Response(null, { status: 503, headers: { "Retry-After": "Sun, 13 Dec 2026 10:00:00 GMT" } }), 0), "2026-12-13T10:00:00.000Z");
  testPriority();
  testIsolatedRetrieval();
  console.log("Bounded meeting downloads, revisions, conditional refresh, content verification, batch history and priority passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

function testPriority() {
  const now = new Date("2026-12-13T12:00:00Z");
  const docs = ["attachment", "agenda", "minutes", "packet", "agenda", "agenda", "agenda"].map((documentType, i) =>
    ({ id: String(i), meetingId: String(i), sourceHost: "example.gov", organizationId: String(i), priorityBody: true, documentType }));
  const dates = new Map(["2026-12-14", "2026-05-01", "2026-12-01", "2026-12-14", "2026-12-25", "2026-12-16", "2026-12-15"].map((date, i) => [String(i), date]));
  const state = new Map(docs.slice(2).map(doc => [doc.id, recordDocumentAttempt({
    documentId: doc.id, sourceId: doc.organizationId, documentType: doc.documentType, meetingDate: dates.get(doc.id)!, status: "unavailable", now,
  })]));
  assert.equal(state.get("3")!.nextAttemptAt, "2026-12-14T12:00:00.000Z", "Revisit a missing agenda packet before its meeting passes");
  assert.deepEqual(selectDocumentRefreshBatch(docs, state, dates, 6, now).map(row => row.id), ["6", "5", "4", "3", "1", "2"]);
}

function testIsolatedRetrieval() {
  const root = process.cwd();
  const fixture = mkdtempSync(path.join(os.tmpdir(), "meeting-download-"));
  const generated = path.join(fixture, "data/generated");
  const stub = path.join(fixture, "stub.mjs");
  const write = (file: string, data: unknown) => writeFileSync(path.join(generated, file), JSON.stringify(data));
  const read = (file: string) => JSON.parse(readFileSync(path.join(generated, file), "utf8"));
  const run = (script: string, runId: string, response: string, ...args: string[]) =>
    execFileSync(process.execPath, ["--import", createRequire(import.meta.url).resolve("tsx"), "--import", stub, path.join(root, "scripts", script), ...args], {
      cwd: fixture, stdio: "pipe", env: { ...process.env, TSX_TSCONFIG_PATH: path.join(root, "tsconfig.json"), DATAOPS_PIPELINE_RUN_ID: runId, RESPONSE: response },
    });
  const attempts = () => read("dataops-retrieval-run.json");
  const index = () => read("public-meeting-document-cache-index.json").records;
  const download = (runId: string, mode: string, ...args: string[]) => run("retrieve-public-meeting-documents.ts", runId, mode, ...args);
  const doc = (id: string, documentType: string) => ({ id, meetingId: id, documentType, priorityBody: true, sourceHost: "example.gov", organizationId: "a", sourceUrl: `https://example.gov/${id}` });
  const source = "public-meeting-source-documents.json";
  const minutes = doc("minutes", "minutes");
  try {
    mkdirSync(generated, { recursive: true });
    writeFileSync(stub, `globalThis.fetch = async (url, init) => {
      const mode = process.env.RESPONSE;
      const etag = init.headers["If-None-Match"];
      if (mode === "304") return new Response(null, { status: etag === '"B"' ? 304 : 400 });
      if (mode === "partial") return new Response("%PDF-1.6 partial", { status: 206 });
      if (mode === "limited") return new Response(null, { status: 429, headers: { "Retry-After": "86400" } });
      if (mode === "error") return new Response("<html><title>Access denied</title></html>");
      if (mode === "repair" && etag) return new Response(null, {status: 304});
      return new Response("%PDF-1.6\\n" + (mode === "repair" ? "B" : mode) + "\\n%%EOF", {headers: {etag: '"' + mode + '"'}});
    };`);
    const docs = [minutes, doc("agenda", "agenda"), doc("other", "agenda"), doc("link", "attachment")];
    write(source, { records: docs, newLinkedDocumentIds: ["link"] });
    download("pipeline", "A", "--limit=1", "--document-type=minutes");
    download("pipeline", "A", "--limit=1", "--force-refresh");
    download("pipeline", "A", "--limit=1", "--force-refresh", "--prefer-new-links");
    assert.deepEqual(attempts().attempts.map((item: { documentId: string }) => item.documentId), ["minutes", "agenda", "link"]);
    assert.equal(attempts().audit.totals.attempts, 3);
    assert.equal(attempts().batches[2].selectedNewLinks, 1);
    assert.equal(read("dataops-change-log.json").changes.length, 3);
    write(source, { records: [minutes] });
    const current = () => index().find((row: { documentId: string }) => row.documentId === "minutes");
    const first = current();
    const legacy = index();
    const prior = legacy.find((row: { documentId: string }) => row.documentId === "minutes");
    prior.previousHash = prior.versions[0].previousHash = prior.contentHash;
    write("public-meeting-document-cache-index.json", { records: legacy });
    download("revised", "B", "--force-refresh");
    const revised = current();
    assert.equal(revised.sourceVersion, 2);
    assert.equal(revised.previousHash, first.contentHash);
    assert.equal(revised.versions[0].previousHash, null);
    const makeDue = () => write("public-meeting-document-refresh-state.json", { records: [{ documentId: "minutes", nextAttemptAt: "2020-01-01", consecutiveFailures: 0 }] });
    makeDue();
    download("same", "304");
    assert.equal(attempts().audit.totals.notModified, 1);
    assert.equal(current().previousHash, first.contentHash);
    for (const bad of ["partial", "error"]) {
      download(bad, bad, "--force-refresh");
      assert.equal(attempts().audit.totals.failed, 1);
      assert.equal(current().contentHash, revised.contentHash);
    }
    const cached = path.join(fixture, revised.stableLocalPath);
    writeFileSync(cached, Buffer.alloc(revised.fileSize, 88));
    makeDue();
    download("repair", "repair");
    assert.equal(readFileSync(cached, "utf8"), "%PDF-1.6\nB\n%%EOF");
    download("restore", "A", "--force-refresh");
    assert.deepEqual(current().versions.map((row: { sourceVersion: number }) => row.sourceVersion), [1, 2, 3]);
    assert.equal(current().previousHash, revised.contentHash);
    assert.equal(current().contentHash, first.contentHash);
    const contents = "A public hearing is required — café façade restoration.";
    const hash = createHash("sha256").update(contents).digest("hex");
    writeFileSync(path.join(generated, "minutes.txt"), contents);
    write("public-meeting-document-cache-index.json", { records: [...index(), { documentId: "text", contentHash: hash, stableLocalPath: "data/generated/minutes.txt" }] });
    write("public-meeting-document-text.json", { records: [
      { documentId: "minutes", extractionMethod: "native_text", textLength: 500, sourceContentHash: revised.contentHash },
      { documentId: "agenda", extractionMethod: "native_text", textLength: 500, sourceContentHash: first.contentHash, textCompleteness: "partial" },
    ] });
    run("verify-public-meeting-cache-content.ts", "verify", "none");
    const verified = read("public-meeting-content-verification.json").records;
    const lookup = (id: string) => verified.find((row: { documentId: string }) => row.documentId === id);
    assert.equal(lookup("text").classification, "verified_text");
    assert.equal(lookup("minutes").extractionSucceeded, false, "Text from a prior revision must not mark the current one as extracted");
    assert.equal(lookup("agenda").ocrNeeded, true, "Long but partial text still needs missing pages checked");
    write(source, { records: docs });
    download("meeting-scope", "A", "--force-refresh", "--meeting-id=agenda", "--document-id=agenda");
    assert.deepEqual(attempts().attempts.map((row: { documentId: string }) => row.documentId), ["agenda"], "A live meeting check must not retrieve other meetings");
    assert.equal(current().contentHash, first.contentHash, "Scoped retrieval preserves unrelated cached versions");
    download("scope-intersection", "A", "--force-refresh", "--meeting-id=minutes", "--document-id=agenda");
    assert.equal(attempts().attempts.length, 0, "Meeting and document scopes intersect rather than widen the batch");
    download("limit", "limited", "--force-refresh");
    assert.equal(attempts().attempts.length, 1);
    assert.equal(attempts().audit.totals.deferredByServer, 3);
    download("paused", "A", "--force-refresh");
    assert.equal(attempts().attempts.length, 0, "Honor the provider's retry window across worker processes");
  } finally { rmSync(fixture, { recursive: true, force: true }); }
}
