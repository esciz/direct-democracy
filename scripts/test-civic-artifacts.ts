import { checkReleaseContinuity, reconcileQuestions } from "@/lib/dataops/voting-transition";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, statfs, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { get, put, head } from "@vercel/blob";
import { MAX_CIVIC_MANIFEST_FILES, REQUIRED_RELEASE_FILES, civicManifestId, releaseArtifactAllowed, validateManifest, workerArtifactAllowed, type ArtifactEntry, type CivicManifest } from "@/lib/dataops/artifact-policy";
import { assertArtifactSnapshot, describeArtifacts, mapBounded, readManifest, restoreManifest, saveManifest, selectArtifactPaths, uploadArtifact } from "@/lib/dataops/blob-checkpoint";
import { copyPreparedRelease, releaseGateAt, trustedCivicAutomation } from "./civic-artifacts";
import { applyReportingPolicy } from "./apply-reporting-policy";
import { compactCivicRuntime } from "./compact-civic-runtime";

const at = Date.parse("2026-09-06T12:00:00Z");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const entry = (name: string, body: string): ArtifactEntry => ({ path: `data/generated/${name}`, bytes: Buffer.byteLength(body), sha256: hash(body), objectKey: `civic-data/objects/${hash(body)}` });
function manifest(files: ArtifactEntry[], updates: Partial<CivicManifest> = {}): CivicManifest {
  const value = { schemaVersion: 1 as const, kind: "worker" as const, createdAt: new Date(at).toISOString(), sourceCommit: "b".repeat(40), sourceDirty: false, files, metrics: {}, coverageComplete: false, ...updates };
  return { ...value, id: civicManifestId(value) };
}
const response = (body: string) => ({ statusCode: 200, stream: new Response(body).body });
function memoryStore() {
  const bodies = new Map<string, string>();
  const writes: Array<{ key: string; overwrite?: boolean }> = [];
  const read = (async (key: string) => bodies.has(key) ? response(bodies.get(key)!) : null) as unknown as typeof get;
  const write = (async (key: string, body: string, options: { allowOverwrite?: boolean }) => {
    writes.push({ key, overwrite: options.allowOverwrite });
    if (bodies.has(key) && !options.allowOverwrite) throw new Error("immutable object already exists");
    bodies.set(key, body);
    return {};
  }) as unknown as typeof put;
  return { bodies, writes, read, write };
}
async function writeJson(root: string, name: string, value: unknown) {
  await mkdir(path.join(root, "data/generated"), { recursive: true });
  await writeFile(path.join(root, "data/generated", name), JSON.stringify(value));
}
function generationReport(status = "succeeded", start = at - 120_000) {
  return { runId: "fixture", startedAt: new Date(start).toISOString(), completedAt: new Date(start + 60_000).toISOString(), stages: [{ status, commands: [
    ...["publish-public-meeting-runtime", "generate-voting-cards", "generate-issue-hubs"].map(name => ({ command: ["tsx", `scripts/${name}.ts`], status })),
    { command: ["tsx", "scripts/collect-public-meetings.ts"], status: "failed" },
    { command: ["tsx", "scripts/audit-upcoming-meeting-coverage.ts", "--strict"], status: "failed" },
  ] }] };
}
async function releaseFixture(root: string) {
  const datasets: Record<string, unknown> = {
    "events-runtime.json": [{ id: "meeting", meeting_alias_ids: ["historical-meeting"] }, { id: "other-meeting" }],
    "public-meeting-items-runtime.json": [{ id: "topic", meeting_id: "meeting" }],
    "voting-cards-runtime.json": [{ id: "question", meeting_id: "historical-meeting", topic_item_id: "topic" }],
    "voting-cards.json": { records: [{ id: "decision", meetingId: "historical-meeting", title: "Approve a budget", jurisdiction: "Nevada", sourceReferences: [], meeting: { title: "Public meeting", href: "/events/meeting", date: "2026-09-06" }, voteCount: { display: "Unknown", totalKnown: 0 }, relatedOfficials: [], relatedIssues: [], financialImpact: {} }] },
    "accountability-graph-runtime.json": { generatedAt: new Date(at).toISOString(), communitySummaries: {} },
    "issues-runtime.json": { records: [{ id: "issue", relatedMeetingIds: ["historical-meeting"] }] },
    "nevada-financial-coverage.json": { records: [{ entityType: "official", entityId: "official-one", campaignFinance: { snapshot: { totalRaised: 1200, totalSpent: 800, cashOnHand: null } } }] },
    "nevada-political-ads.json": { ads: [{ id: "ad-filing" }] },
    "nevada-public-organizations.json": { records: [{ id: "organization" }] },
    "public-site-integrity-audit.json": { generatedAt: new Date(at - 60_000).toISOString(), launchReady: false, totals: { critical: 0 } },
    "meetings-pipeline-run.json": generationReport(),
  };
  for (const [name, body] of Object.entries(datasets)) await writeJson(root, name, body);
  return datasets;
}

async function testQuestionContinuity() {
  const question = (id: string) => ({ id, meeting_id: "m", topic_item_id: id + "-item", source_url: "https://example.gov/a.pdf",
    review_status: "approved", confidence_score: 0.91, outcome_text: id === "held" ? "Approved as to form" : null, outcome_status: id === "held" ? "approved" : "unknown" });
  const questions = [question("kept"), question("held")];
  const topics = questions.map(q => ({ id: q.topic_item_id, meeting_id: q.meeting_id,
    source_url: q.source_url, title: q.id, source_text: "Source passage " + q.id,
    parser_status: "partially_parsed", source_method: "manual_cache", vote_outcome: q.outcome_text }));
  const decisions = questions.map(q => ({ sourceVotingCardId: q.id, agendaItemId: q.topic_item_id, meetingId: "m",
    reviewStatus: "needs_review", voteOutcome: "unknown", relatedOfficials: [] as string[],
    sourceReferences: [{ url: q.source_url }], voteCount: { totalKnown: 0, yes: 0, no: 0, abstain: 0, absent: 0, unknown: 0 } }));
  const old = { topics, questions };
  const next = { topics, questions: [questions[0], question("new")], decisions };
  assert.deepEqual(reconcileQuestions(old, next), { retained: 1, held: 1, active: 2, added: 1 });
  for (const mutate of [
    (c: typeof next) => c.questions.shift(),
    (c: typeof next) => c.topics.pop(),
    (c: typeof next) => { c.topics[1].vote_outcome = null; },
    (c: typeof next) => { c.questions[1].topic_item_id = "held-item"; },
    (c: typeof next) => c.decisions.pop(),
    (c: typeof next) => c.decisions.push(decisions[1]),
    (c: typeof next) => { c.topics[1].source_text = "Different"; },
    (c: typeof next) => { c.topics[1].source_url = "https://example.gov/other.pdf"; },
    (c: typeof next) => { c.decisions[1].meetingId = "different"; },
    (c: typeof next) => { c.decisions[1].sourceReferences = []; },
    (c: typeof next) => { c.decisions[1].reviewStatus = "approved"; },
    (c: typeof next) => { c.decisions[1].voteOutcome = "denied"; },
    (c: typeof next) => { c.decisions[1].voteCount.yes = 1; },
    (c: typeof next) => { c.decisions[1].relatedOfficials.push("unverified"); },
    (c: typeof next) => { c.questions[0].confidence_score = 0.1; },
  ]) {
    const changed = structuredClone(next);
    mutate(changed);
    assert.throws(() => reconcileQuestions(old, changed), /release_unexpected_record_loss/);
  }
  const parsed = structuredClone(old);
  parsed.topics[1].parser_status = "parsed";
  assert.throws(() => reconcileQuestions(parsed, { ...next, topics: parsed.topics }), /unexplained_outcome_change/);
  const prior = manifest([], { kind: "release", metrics: { votingQuestions: 100, meetings: 100 } });
  const metrics = { votingQuestions: 80, meetings: 80 };
  assert.equal(await checkReleaseContinuity(prior, metrics, ""), null);
  await assert.rejects(checkReleaseContinuity(prior, { ...metrics, votingQuestions: 79 }, ""), /loss:votingQuestions/);
  const pinned = { ...prior, id: "4d1da58ff9761108179a94e622d0ea240b6793a49b3aba934d2777382ab9dcfc" };
  await assert.rejects(checkReleaseContinuity(pinned, { votingQuestions: 20, meetings: 70 }, ""), /loss:votingQuestions,meetings/);
  await assert.rejects(checkReleaseContinuity(pinned, { ...metrics, votingQuestions: 20 }, ""), /unrecognized_previous_evidence/);
  const wrong = entry("voting-cards-runtime.json", "wrong");
  wrong.sha256 = "8413dc92a28c2c944cc622fde9781215b387a585573d60d96708e56ba794e139";
  await assert.rejects(checkReleaseContinuity({ ...pinned, files: [wrong] }, { ...metrics, votingQuestions: 20 }, "",
    async () => Buffer.from("wrong")), /previous_evidence_hash_mismatch/);
}

async function main() {
  await testQuestionContinuity();
  for (const event of ["push", "schedule", "workflow_dispatch"]) {
    const env = { GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: event };
    assert.equal(trustedCivicAutomation(env, ["--automation"]), true, "Trusted main refresh can publish its validated candidate");
    assert.equal(trustedCivicAutomation(env, []), false);
    assert.equal(trustedCivicAutomation({ ...env, GITHUB_REF: "refs/heads/codex/preview" }, ["--automation"]), false);
    assert.equal(trustedCivicAutomation({ ...env, GITHUB_ACTIONS: "false" }, ["--automation"]), false);
  }
  for (const event of ["pull_request", "pull_request_target", "", "unknown"]) {
    assert.equal(trustedCivicAutomation({ GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: event }, ["--automation"]), false);
  }
  const root = await mkdtemp(path.join(os.tmpdir(), "civic-artifacts-"));
  try {
    for (const name of ["../.env", "data/private/identity/identity-store.json", "data/generated/nv-sos-session.json", "data/raw/nv-sos/blocked/cookie.json", "data/generated/../private/a.json", "data/generated/meetings-pipeline-run 2.json", "data/generated/.dataops-pipeline.lock", "data/imports/political-ads/resident-uploads.json", "data/imports/political-ads/fec-api-token.json"]) assert.equal(workerArtifactAllowed(name), false, name);
    for (const name of REQUIRED_RELEASE_FILES) assert.equal(releaseArtifactAllowed(name), true, name);
    for (const name of ["data/imports/political-ads/fec-collection-state.json", "data/imports/political-ads/fec-nevada-independent-expenditures.json", "data/raw/nevada-financials/sitemap.xml", "data/generated/dataops-pipeline-targeted-run.json"]) assert.equal(workerArtifactAllowed(name), true, name);
    assert.equal(releaseArtifactAllowed("data/generated/public-meeting-items.json"), false);
    assert.equal(workerArtifactAllowed("data/generated/public-meeting-browser-refresh-state.json"), true);
    assert.equal(releaseArtifactAllowed("data/generated/public-meeting-browser-refresh-state.json"), false);
    assert.equal(workerArtifactAllowed("data/generated/public-meeting-document-cache/source/one.pdf"), true);
    assert.equal(releaseArtifactAllowed("data/generated/public-meeting-document-cache/source/one.pdf"), false);
    assert.equal(releaseArtifactAllowed("data/imports/political-ads/fec-collection-state.json"), false);
    const publicDocuments = [
      "data/generated/public-meeting-document-cache/ccsd-community-diligentoneplatform-com-document-66679-board-20work-20session-20-/minutes.pdf",
      "data/generated/public-meeting-document-cache/source/Board Work Session.PDF",
      "data/generated/public-meeting-document-cache/source/board%20work%20session.pdf",
      "data/generated/public-meeting-document-text-cache/board-work-session/minutes.txt",
      "data/generated/public-meeting-document-cache/elkocounty-granicus-com-viewpublisherrss-php-view-id-5-mode-minutes/feed.xml",
      "data/generated/public-meeting-document-cache/special-session/feed.xml",
      "data/raw/public-meetings/board-study-session/agenda.xml",
      "data/manual-sources/public-meetings/sparks-city-council/agendas/cancelled-planning-commission-study-session-agenda.pdf",
      "data/manual-sources/public-meetings/nv-legislature/bills/36th-2025-special-session.html",
    ];
    const privateDocuments = [
      "data/generated/public-meeting-document-cache/session/minutes.pdf",
      "data/generated/public-meeting-document-cache/auth-session/board-work-session.pdf",
      "data/generated/public-meeting-document-cache/browser-session.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-token.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-cookie.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-credentials.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-password.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-secret.json",
      "data/generated/public-meeting-document-cache/source/board-work-session-identity.json",
      "data/generated/public-meeting-document-cache/private/board-work-session.pdf",
      "data/generated/public-meeting-document-cache/source/work-session-session-state.json",
      "data/generated/public-meeting-document-cache/source/special-sessionStorage.json",
      "data/generated/public-meetings-special-session.json",
      "data/generated/nv-sos-text/special-session.txt",
      "data/raw/nv-sos/work-session.json",
      "data/manual-sources/public-meetings/private/board-study-session.pdf",
      "data/manual-sources/public-meetings/henderson-city-council/metadata/undated-api-json-1-shared-getfontsizecookie.json",
    ];
    for (const name of publicDocuments) {
      assert.equal(workerArtifactAllowed(name), true, name);
      assert.equal(releaseArtifactAllowed(name), false, "Public source bytes belong only in worker checkpoints");
    }
    for (const name of privateDocuments) assert.equal(workerArtifactAllowed(name), false, name);
    for (const name of [
      "data/generated/public-meeting-document-cache/../private/board-work-session.pdf",
      "data/generated/public-meeting-document-cache/.session/board-work-session.pdf",
      "data/generated/public-meeting-document-cache/source/board-work-session.pdf\0",
      "data/generated/public-meeting-document-cache\\source\\board-work-session.pdf",
      "/data/generated/public-meeting-document-cache/source/board-work-session.pdf",
    ]) assert.equal(workerArtifactAllowed(name), false, name);

    // Exercise directory traversal and the manual-source ledger gate, not only
    // the path helper: both previously dropped legitimate meeting sessions.
    const sourceRoot = path.join(root, "source-selection");
    const unreferenced = "data/manual-sources/public-meetings/school/board-work-session.pdf";
    const blocked = "data/generated/public-meeting-document-cache/blocked/board-work-session.pdf";
    const quarantined = "data/generated/public-meeting-document-cache/quarantine/board-work-session.pdf";
    for (const name of [...publicDocuments, ...privateDocuments, unreferenced, blocked, quarantined]) {
      await mkdir(path.dirname(path.join(sourceRoot, name)), { recursive: true });
      await writeFile(path.join(sourceRoot, name), "public-document-fixture");
    }
    await writeJson(sourceRoot, "public-meeting-document-cache-index.json", { records: [...publicDocuments, ...privateDocuments].map(stableLocalPath => ({ stableLocalPath })) });
    const sourcePaths = await selectArtifactPaths(sourceRoot, "worker");
    for (const name of publicDocuments) assert(sourcePaths.includes(name), `Public source must survive checkpoint selection: ${name}`);
    for (const name of [...privateDocuments, unreferenced, blocked, quarantined]) assert(!sourcePaths.includes(name), `Private/unreferenced source must remain excluded: ${name}`);
    const sourceEntries = await describeArtifacts(sourceRoot, sourcePaths);
    const restoredSources = path.join(root, "restored-public-sources");
    await restoreManifest(restoredSources, manifest(sourceEntries), (async (key: string) => {
      const source = sourceEntries.find(candidate => candidate.objectKey === key)!;
      return response(await readFile(path.join(sourceRoot, source.path), "utf8"));
    }) as unknown as typeof get);
    for (const name of publicDocuments) assert.equal(await readFile(path.join(restoredSources, name), "utf8"), "public-document-fixture", `Public source must survive validated restore: ${name}`);
    const valid = entry("events-runtime.json", "[]");
    const original = manifest([valid]);
    validateManifest(original, "worker");
    const expandedArchive = manifest(Array.from({ length: 50_001 }, (_, index) => ({ ...valid, path: `data/generated/events-runtime-${index}.json`, sha256: hash(String(index)), objectKey: `civic-data/objects/${hash(String(index))}` })));
    validateManifest(expandedArchive, "worker");
    assert(MAX_CIVIC_MANIFEST_FILES >= expandedArchive.files.length, "Worker manifest ceiling must accommodate the recovered archive growth");
    for (const change of [{ createdAt: new Date(at + 1000).toISOString() }, { metrics: { meetings: 1 } }, { coverageComplete: true }, { sourceCommit: "c".repeat(40) }, { sourceDirty: true }, { files: [{ ...valid, objectKey: `public-meeting-cache/sha256/${valid.sha256.slice(0, 2)}/${valid.sha256}` }] }]) {
      assert.throws(() => validateManifest({ ...original, ...change }, "worker"), /identity_mismatch/);
    }
    assert.equal(civicManifestId(manifest([valid], { metrics: { a: 1, b: 2 } })), civicManifestId(manifest([valid], { metrics: { b: 2, a: 1 } })));
    assert.throws(() => validateManifest(manifest([{ ...valid, path: "data/private/identity.json" }]), "worker"), /invalid_artifact_entry/);
    assert.throws(() => validateManifest(manifest([{ ...valid, objectKey: "https://attacker.invalid/" }]), "worker"), /invalid_artifact_object_key/);
    assert.throws(() => validateManifest(manifest([valid, valid]), "worker"), /invalid_artifact_entry/);
    assert.throws(() => validateManifest(manifest([valid], { kind: "release" }), "release"), /missing_release_artifact/);
    assert.throws(() => validateManifest(manifest([valid], { metrics: { negative: -1 } }), "worker"), /provenance_or_metrics/);
    assert.throws(() => validateManifest(manifest([valid, { ...valid, path: "data/generated/issues-runtime.json", bytes: valid.bytes + 1 }]), "worker"), /content_hash_size/);

    const started: number[] = [];
    let drain: (() => void) | undefined;
    let settled = false;
    const pending = mapBounded([0, 1, 2, 3], 2, async value => {
      started.push(value);
      if (value === 0) throw new Error("fixture failure");
      await new Promise<void>(resolve => { drain = resolve; });
      settled = true;
      return value;
    });
    const rejected = assert.rejects(pending, /fixture failure/);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(started, [0, 1]);
    assert.equal(settled, false);
    drain!();
    await rejected;
    assert.equal(settled, true, "in-flight work must finish before cleanup");
    assert.deepEqual(started, [0, 1], "failure must stop scheduling more work");

    await mkdir(path.join(root, "data/generated"), { recursive: true });
    await writeFile(path.join(root, valid.path), '["last-good"]');
    const readBad = (async () => response("wrong hash")) as unknown as typeof get;
    const waits: number[] = [];
    const fast = { sleep: async (ms: number) => { waits.push(ms); } };
    await assert.rejects(restoreManifest(root, original, readBad, fast));
    assert.deepEqual(waits.splice(0), [1000, 2000], "corrupt data never receives the extended service retry budget");
    let outageAttempts = 0;
    const outage = (async () => {
      outageAttempts++;
      throw Object.assign(new Error("temporary outage"), { $metadata: { httpStatusCode: 503 } });
    }) as unknown as typeof get;
    await assert.rejects(restoreManifest(root, original, outage, fast), /temporary outage/);
    assert.equal(outageAttempts, 6);
    assert.deepEqual(waits.splice(0), [1000, 2000, 15000, 45000, 90000]);
    const forbidden = (async () => {
      throw Object.assign(new Error("We encountered an internal error. Please try again."), { status: 403 });
    }) as unknown as typeof get;
    await assert.rejects(restoreManifest(root, original, forbidden, fast));
    assert.deepEqual(waits.splice(0), [1000, 2000], "an explicit denial cannot receive extended retries");
    assert.deepEqual(await readdir(path.join(root, ".local/civic-restore")), []);
    assert.equal(await readFile(path.join(root, valid.path), "utf8"), '["last-good"]');
    let readAttempts = 0;
    const readGood = (async () => response(++readAttempts === 1 ? "[" : "[]")) as unknown as typeof get;
    assert.equal((await restoreManifest(root, original, readGood)).restored, 1);
    assert.equal(readAttempts, 2, "A truncated successful HTTP response is retried and reverified before installation");
    const noRead = (async () => { throw new Error("unchanged files must not download"); }) as unknown as typeof get;
    assert.equal((await restoreManifest(root, original, noRead)).restored, 0);
    assert.deepEqual(await readdir(path.join(root, ".local/civic-restore")), []);

    // Verify all downloads before replacing any current file, including a retry
    // after the first file staged successfully and a later file was corrupt.
    const second = entry("issues-runtime.json", '{"records":[]}');
    const both = manifest([valid, second]);
    await writeFile(path.join(root, valid.path), "old events");
    await writeFile(path.join(root, second.path), "old issues");
    await assert.rejects(restoreManifest(root, both, (async (key: string) => response(key === valid.objectKey ? "[]" : "corrupt")) as unknown as typeof get));
    assert.equal(await readFile(path.join(root, valid.path), "utf8"), "old events");
    assert.equal(await readFile(path.join(root, second.path), "utf8"), "old issues");
    await writeFile(path.join(root, valid.path), "[]");
    assert.equal((await restoreManifest(root, both, (async (key: string) => {
      assert.equal(key, second.objectKey, "retry must never reuse or download already-correct earlier staging");
      return response('{"records":[]}');
    }) as unknown as typeof get)).restored, 1);

    // The archive can return the same internal failure through three consecutive
    // attempts. Keep successful objects in staging while the failing read backs off.
    await writeFile(path.join(root, valid.path), "old events");
    await writeFile(path.join(root, second.path), "old issues");
    let healthy = 0, unstable = 0;
    const afterOutage = await restoreManifest(root, both, (async (key: string) => {
      if (key === valid.objectKey) { healthy++; return response("[]"); }
      if (++unstable <= 3) throw new Error("We encountered an internal error. Please try again.");
      return response('{"records":[]}');
    }) as unknown as typeof get, fast);
    assert.equal(afterOutage.restored, 2);
    assert.deepEqual([healthy, unstable], [1, 4]);
    assert.deepEqual(waits.splice(0), [1000, 2000, 15000]);
    assert.equal(await readFile(path.join(root, valid.path), "utf8"), "[]");
    assert.equal(await readFile(path.join(root, second.path), "utf8"), '{"records":[]}');

    // A filesystem failure during the second commit restores both originals.
    await writeFile(path.join(root, valid.path), "old events");
    await writeFile(path.join(root, second.path), "old issues");
    let interrupted = false;
    await assert.rejects(restoreManifest(root, both, (async (key: string) => response(key === valid.objectKey ? "[]" : '{"records":[]}')) as unknown as typeof get, {
      renameFile: async (source, destination) => {
        if (!interrupted && String(source).includes(`${path.sep}next${path.sep}`) && destination === path.join(root, second.path)) { interrupted = true; throw new Error("fixture commit failure"); }
        return rename(source, destination);
      },
    }), /fixture commit failure/);
    assert.equal(await readFile(path.join(root, valid.path), "utf8"), "old events");
    assert.equal(await readFile(path.join(root, second.path), "utf8"), "old issues");
    assert.deepEqual(await readdir(path.join(root, ".local/civic-restore")), []);

    const disk = await statfs(root);
    const tooMany = Math.ceil(Number(disk.bavail) * Number(disk.bsize) / 1_000_000_000) + 1;
    if (tooMany <= 50_000) await assert.rejects(restoreManifest(root, manifest(Array.from({ length: tooMany }, (_, index) => ({ ...entry(`events-runtime-${index}.json`, String(index)), bytes: 1_000_000_000 }))), noRead), /insufficient_disk_space/);

    const store = memoryStore();
    await saveManifest(original, store.write, store.read);
    assert.deepEqual(store.writes, [{ key: `civic-data/worker/${original.id}.json`, overwrite: false }, { key: "civic-data/worker/latest.json", overwrite: true }]);
    assert.equal((await readManifest("worker", original.id, store.read))?.id, original.id);
    store.writes.length = 0;
    await saveManifest(original, store.write, store.read);
    assert.equal(store.writes.length, 1, "retry only writes latest; immutable version is never overwritten");
    const next = manifest([valid], { createdAt: new Date(at + 1000).toISOString() });
    await saveManifest(next, store.write, store.read);
    await assert.rejects(saveManifest(original, store.write, store.read), /stale_manifest/);
    await saveManifest(original, store.write, store.read, { rollback: true });
    assert.equal((await readManifest("worker", "latest", store.read))?.id, original.id);
    const absent = manifest([valid], { createdAt: new Date(at - 1000).toISOString() });
    await assert.rejects(saveManifest(absent, store.write, store.read, { rollback: true }), /requires_existing_immutable_manifest/);
    assert.equal((await readManifest("worker", "latest", store.read))?.id, original.id);
    store.bodies.set(`civic-data/worker/${next.id}.json`, JSON.stringify(original));
    await assert.rejects(readManifest("worker", next.id, store.read), /path_identity_mismatch/);
    const failed = memoryStore();
    const failedCalls: string[] = [];
    await assert.rejects(saveManifest(original, (async (key: string) => { failedCalls.push(key); throw new Error("fixture upload failed"); }) as unknown as typeof put, failed.read));
    assert.equal(failedCalls.length, 1, "failed immutable-version upload must not update latest");

    await mkdir(path.join(root, "outside"));
    await writeFile(path.join(root, "outside/one.pdf"), "[]");
    await symlink(path.join(root, "outside"), path.join(root, "data/generated/public-meeting-document-cache"));
    const linked = { ...valid, path: "data/generated/public-meeting-document-cache/one.pdf" };
    await assert.rejects(restoreManifest(root, manifest([linked]), readGood), /symlink/);
    await assert.rejects(describeArtifacts(root, [linked.path]), /symlink/);
    await writeJson(root, "public-meeting-document-cache-index.json", { records: [] });
    await writeJson(root, "identity-private.json", {});
    await mkdir(path.join(root, "data/imports/political-ads"), { recursive: true });
    for (const name of ["fec-collection-state.json", "fec-nevada-independent-expenditures.json", "resident-uploads.json"]) await writeFile(path.join(root, "data/imports/political-ads", name), "{}");
    const selected = await selectArtifactPaths(root, "worker");
    assert(!selected.some(name => /identity|outside|resident/.test(name)));
    assert(selected.includes("data/imports/political-ads/fec-collection-state.json"));
    assert(selected.includes("data/imports/political-ads/fec-nevada-independent-expenditures.json"));

    const fixtures = await releaseFixture(root);
    const uploadBytes = "durable agenda text";
    const uploading = entry("retry-fixture.txt", uploadBytes);
    await writeFile(path.join(root, uploading.path), uploadBytes);
    const replayPut = (async (_key: string, body: Buffer, options: { multipart: boolean }) => {
      assert.ok(Buffer.isBuffer(body), "Non-multipart retries need replayable bytes, not a consumed stream");
      assert.equal(options.multipart, false);
      for (let retry = 0; retry < 2; retry++) assert.equal(await new Response(new Uint8Array(body)).text(), uploadBytes);
      return {};
    }) as unknown as typeof put;
    const uploadHead = (async () => ({ size: uploading.bytes })) as unknown as typeof head;
    await uploadArtifact(root, uploading, new Map(), { put: replayPut, head: uploadHead });
    await writeFile(path.join(root, uploading.path), "changed before upload");
    await assert.rejects(uploadArtifact(root, uploading, new Map(), { put: replayPut, head: uploadHead }), /changed_before_upload/);
    const current = releaseGateAt(root, { at });
    assert.equal(current.coverageComplete, false, "explicit coverage gaps and failed collection must preserve valid last-good data");
    assert.equal(current.metrics.meetings, 2);
    assert.equal(current.metrics.decisions, 1);
    const financeReport = generationReport();
    financeReport.stages[0].commands.push({ command: ["tsx", "scripts/audit-nevada-financial-coverage.ts", "--strict"], status: "failed" });
    await writeJson(root, "meetings-pipeline-run.json", financeReport);
    assert.throws(() => releaseGateAt(root, { at }), /finance_audit_missing/);
    const financeAudit = { generatedAt: new Date(at - 60_000).toISOString(), coverageSha256: hash(JSON.stringify(fixtures["nevada-financial-coverage.json"])), strictPassed: true, freshnessPassed: false };
    await writeJson(root, "nevada-financial-coverage-audit.json", financeAudit);
    assert.equal(releaseGateAt(root, { at }).coverageComplete, false, "Verified structural integrity permits publication with an explicit freshness gap");
    // Exercise the actual production order: finance audit -> runtime packaging
    // -> release gate. Both legacy and newly collected serialization must survive.
    await writeJson(root, "accountability-graph.json", { generatedAt: new Date(at).toISOString(), totals: {}, communitySummaries: {} });
    for (const financeBytes of [JSON.stringify(fixtures["nevada-financial-coverage.json"], null, 2) + "\n", JSON.stringify(fixtures["nevada-financial-coverage.json"]) + "\n"]) {
      await writeFile(path.join(root, "data/generated/nevada-financial-coverage.json"), financeBytes);
      await writeJson(root, "nevada-financial-coverage-audit.json", { ...financeAudit, coverageSha256: hash(financeBytes) });
      const beforePackaging = releaseGateAt(root, { at });
      await compactCivicRuntime(root);
      await compactCivicRuntime(root);
      assert.equal(await readFile(path.join(root, "data/generated/nevada-financial-coverage.json"), "utf8"), financeBytes, "Packaging must preserve exact audited financial bytes");
      assert.deepEqual(releaseGateAt(root, { at }), beforePackaging);
      await writeFile(path.join(root, "data/generated/nevada-financial-coverage.json"), financeBytes.replace("1200", "1201"));
      assert.throws(() => releaseGateAt(root, { at }), /coverage_hash_mismatch/, "Actual financial changes must still fail closed");
    }
    for (const [name, body] of Object.entries(fixtures)) await writeJson(root, name, body);
    await writeJson(root, "meetings-pipeline-run.json", financeReport);
    for (const change of [{ strictPassed: false }, { coverageSha256: "a".repeat(64) }, { generatedAt: new Date(at - 86400_000).toISOString() }, { coverageGeneratedAt: "unrelated" }]) {
      await writeJson(root, "nevada-financial-coverage-audit.json", { ...financeAudit, ...change });
      assert.throws(() => releaseGateAt(root, { at }), /finance_integrity_not_verified/);
    }
    await writeJson(root, "nevada-financial-coverage-audit.json", { ...financeAudit, freshnessPassed: true });
    assert.throws(() => releaseGateAt(root, { at }), /finance_audit_failure_unexplained/);
    await writeJson(root, "meetings-pipeline-run.json", fixtures["meetings-pipeline-run.json"]);
    await rm(path.join(root, "data/generated/nevada-financial-coverage-audit.json"));
    const cases: Array<[string, unknown, RegExp]> = [
      ["public-meeting-items-runtime.json", [{ id: "topic", meeting_id: "missing" }], /topic_missing_meeting/],
      ["voting-cards-runtime.json", [{ id: "question", meeting_id: "other-meeting", topic_item_id: "topic" }], /invalid_topic_reference/],
      ["voting-cards-runtime.json", [{ id: "question", meeting_id: "meeting" }], /invalid_topic_reference/],
      ["voting-cards.json", { records: [{ id: "decision", meetingId: "missing" }] }, /decision_missing_meeting/],
      ["issues-runtime.json", { records: [{ id: "issue", relatedMeetingIds: ["missing"] }] }, /issue_missing_meeting/],
      ["nevada-financial-coverage.json", { records: [{ entityType: "official", entityId: "a", campaignFinance: { snapshot: { totalRaised: null, totalSpent: 0 } } }] }, /invalid_financial_amount/],
      ["nevada-political-ads.json", { ads: [{ id: "duplicate" }, { id: "duplicate" }] }, /invalid_identity/],
      ["nevada-public-organizations.json", { records: [] }, /empty_core_dataset/],
      ["public-site-integrity-audit.json", { generatedAt: new Date(at).toISOString(), launchReady: false, totals: { critical: 1 } }, /integrity_audit/],
      ["public-site-integrity-audit.json", { generatedAt: new Date(at - 25 * 60 * 60_000).toISOString(), launchReady: false, totals: { critical: 0 } }, /integrity_audit/],
      ["meetings-pipeline-run.json", generationReport("failed"), /core_generation_not_verified/],
      ["events-runtime.json", [{ id: "meeting", meeting_alias_ids: ["other-meeting"] }, { id: "other-meeting" }], /ambiguous_meeting_alias/],
    ];
    for (const [name, value, expected] of cases) {
      await writeJson(root, name, value);
      assert.throws(() => releaseGateAt(root, { at }), expected, name);
      await writeJson(root, name, fixtures[name]);
    }
    await writeJson(root, "dataops-pipeline-run.json", { startedAt: new Date(at - 5000).toISOString(), completedAt: "invalid", stages: [] });
    assert.throws(() => releaseGateAt(root, { at }), /collection_run_incomplete/);
    await rm(path.join(root, "data/generated/dataops-pipeline-run.json"));
    await writeJson(root, "meetings-pipeline-targeted-run.json", generationReport("failed", at - 30_000));
    assert.throws(() => releaseGateAt(root, { at }), /core_generation_not_verified/);
    await rm(path.join(root, "data/generated/meetings-pipeline-targeted-run.json"));
    for (const command of [
      ["npm", "run", "meetings:briefs:audit"],
      ...["discover-public-meeting-source-documents", "retrieve-public-meeting-documents", "verify-public-meeting-cache-content",
        "audit-public-meeting-document-cache", "extract-public-meeting-document-text", "run-public-meeting-ocr",
        "reconcile-reviewed-meeting-document-associations", "audit-public-meeting-documents"].map(name => ["tsx", "scripts/" + name + ".ts"]),
    ]) {
      const failed = generationReport();
      failed.stages[0].commands.push({ command, status: "failed" });
      await writeJson(root, "meetings-pipeline-run.json", failed);
      assert.throws(() => releaseGateAt(root, { at }), /release_(core_generation_failed|meeting_briefs_failed)/, command.join(" "));
      assert.equal(releaseGateAt(root, { at, historical: true }).metrics.meetings, 2, "Historic rollback keeps its original gate");
    }
    const minutesCommand = ["scripts/reprocess-cached-meeting-items.ts", "--document-type=minutes", "--limit=400"];
    const mixedPass = generationReport();
    mixedPass.stages[0].commands.push(
      { command: ["node", "--import", "tsx", ...minutesCommand], status: "failed" },
      { command: ["node", "--import", "tsx", "scripts/reprocess-cached-meeting-items.ts"], status: "succeeded" },
    );
    await writeJson(root, "meetings-pipeline-run.json", mixedPass);
    assert.throws(() => releaseGateAt(root, { at }), /core_generation_failed:reprocess-cached-meeting-items/, "Default success must not hide failure of the reserved minutes pass");
    const recovered = { startedAt: new Date(at - 30_000).toISOString(), completedAt: new Date(at - 1000).toISOString(), stages: [{ commands: [{ command: ["tsx", ...minutesCommand.slice(0, -1), "--limit=2000"], status: "succeeded" }] }] };
    await writeJson(root, "meetings-pipeline-targeted-run.json", recovered);
    assert.throws(() => releaseGateAt(root, { at }), /core_generation_failed:reprocess-cached-meeting-items/, "Different arguments do not prove the failed invocation completed");
    recovered.stages[0].commands[0].command = ["tsx", ...minutesCommand];
    await writeJson(root, "meetings-pipeline-targeted-run.json", recovered);
    assert.equal(releaseGateAt(root, { at }).metrics.meetings, 2, "A later completed identical invocation recovers the failure, regardless of TS launcher");
    await writeJson(root, "meetings-pipeline-targeted-run.json", { ...recovered, completedAt: null });
    assert.throws(() => releaseGateAt(root, { at }), /collection_run_incomplete/, "An unfinished matching retry cannot clear the gate");
    await writeJson(root, "meetings-pipeline-run.json", fixtures["meetings-pipeline-run.json"]);
    await rm(path.join(root, "data/generated/meetings-pipeline-targeted-run.json"));
    await writeFile(path.join(root, "data/generated/.dataops-pipeline.lock"), "{}");
    assert.throws(() => releaseGateAt(root, { at }), /collector_is_active/);
    assert.equal(releaseGateAt(root, { at, historical: true }).coverageComplete, false);
    await rm(path.join(root, "data/generated/.dataops-pipeline.lock"));

    // Rollback validation uses original audit time, verifies stored bytes, and
    // recomputes the original counts before moving the pointer.
    const historicalFiles = await describeArtifacts(root, Object.keys(fixtures).map(name => `data/generated/${name}`).sort());
    const release = manifest(historicalFiles, { kind: "release", metrics: current.metrics });
    validateManifest(release, "release");
    await assertArtifactSnapshot(root, release);
    // Reproduce the production failure: prebuild changes the accountability
    // summary after prepare, even when public record counts remain unchanged.
    applyReportingPolicy(root);
    await assert.rejects(assertArtifactSnapshot(root, release), /prepared_civic_artifacts_changed:.*accountability-graph-runtime/);
    const finalizedFiles = await describeArtifacts(root, await selectArtifactPaths(root, "release"));
    const finalized = manifest(finalizedFiles, { kind: "release", metrics: current.metrics });
    const handoff = await mkdtemp(path.join(os.tmpdir(), "civic-public-handoff-"));
    try {
      await copyPreparedRelease(root, handoff, finalized);
      await assertArtifactSnapshot(handoff, finalized);
      assert.deepEqual(await describeArtifacts(handoff, finalized.files.map(file => file.path)), finalized.files);
      assert.deepEqual((await readdir(handoff)).sort(), ["data"], "Handoff contains only public artifacts");
      await writeJson(handoff, "events-runtime.json", [{ id: "tampered" }]);
      await assert.rejects(copyPreparedRelease(handoff, root, finalized), /prepared_civic_artifacts_changed:.*events-runtime/);
      await assertArtifactSnapshot(root, finalized); // Reject before copying any file.
    } finally { await rm(handoff, { recursive: true, force: true }); }
    // Restore the earlier fixture for independent historical rollback tests.
    for (const [name, value] of Object.entries(fixtures)) await writeJson(root, name, value);
    const restoredRoot = await mkdtemp(path.join(os.tmpdir(), "civic-release-history-"));
    try {
      const objects = new Map(await Promise.all(historicalFiles.map(async file => [file.objectKey, await readFile(path.join(root, file.path), "utf8")] as const)));
      await restoreManifest(restoredRoot, release, (async (key: string) => objects.has(key) ? response(objects.get(key)!) : null) as unknown as typeof get);
      assert.deepEqual(releaseGateAt(restoredRoot, { at: Date.parse(release.createdAt), historical: true }).metrics, release.metrics);
      assert.throws(() => releaseGateAt(restoredRoot, { at: at + 48 * 60 * 60_000 }), /integrity_audit/);
    } finally { await rm(restoredRoot, { recursive: true, force: true }); }
    console.log("Civic artifact regression checks passed: privacy allowlist, FEC checkpoints, immutable provenance, interrupted restore/retry/rollback, disk and symlink boundaries, publication order, release cross-references, failed-generation gates, historical rollback validation.");
  } finally { await rm(root, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
