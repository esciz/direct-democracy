import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { ArtifactEntry } from "@/lib/dataops/artifact-policy";
import { calendarEvidence, isUpcoming, trackedBoards } from "@/lib/dataops/calendar-evidence";
import { publicHealth } from "@/lib/dataops/public-health";
import { buildSourceHealth } from "./source-health";

const createdAt = "2026-12-20T13:30:16.958Z";
const now = Date.parse(createdAt);
const root = mkdtempSync(join(tmpdir(), "health-"));
const files: ArtifactEntry[] = [];
const fixture = (name: string, data: unknown) => {
  const path = "data/generated/" + name + ".json", bytes = Buffer.from(JSON.stringify(data));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(join(root, path), bytes);
  const entry = { path, sha256, bytes: bytes.length, objectKey: "private-object-key" };
  const index = files.findIndex(f => f.path === path);
  if (index >= 0) files[index] = entry;
  else files.push(entry);
  return sha256;
};
try {
  mkdirSync(join(root, "data/generated"), { recursive: true });
  const [city, county] = trackedBoards;
  const events = trackedBoards.map(b => ({ id: "meeting-" + b.id + "-example", governing_body: b.name, meeting_date: "2027-01-04" }));
  const providers = trackedBoards.map(b => ({ source_id: b.id, meetings_parsed: 1, failures: 0 }));
  const rows = trackedBoards.map(b => ({ providerId: b.id, strictBlocking: false, upcomingMeetings: 1 }));
  const data = { rows: 10, latest: "2026-12-18", checkedAt: createdAt, sha256: "f".repeat(64) };
  const ledger = { status: "verified", data };
  const finance = fixture("nevada-financial-coverage", { generatedAt: createdAt, records: [] });
  const totals = { auditedEntities: 12, sourceChecksDeferred: 0, sourcesUnavailable: 0, sourceRequestsUsingCacheAfterError: 0 };
  const audit = { strictPassed: true, generatedAt: createdAt, coverageGeneratedAt: createdAt, freshnessPassed: true, coverageSha256: finance, totals };
  fixture("nevada-financial-coverage-audit", audit);
  fixture("nevada-financial-records-runtime", { carson: ledger, washoe: ledger });
  fixture("upcoming-meeting-coverage-audit", { generatedAt: createdAt, totals: { strictBlockingProviders: 0 }, rows });
  fixture("public-meeting-provider-report", providers);
  fixture("events-runtime", events);
  fixture("dataops-pipeline-run", { completedAt: createdAt, stages: [{ status: "succeeded" }] });
  const get = () => buildSourceHealth(root, { createdAt, files });
  const release = { createdAt, id: "1".repeat(64), sourceCommit: "2".repeat(40), health: get(), coverageComplete: true };
  assert.equal(release.health.finance?.state.verified,0);
  assert.equal(release.health.finance?.state.scheduled,false);
  assert.equal(release.health.finance?.state.published,122);
  assert.equal(publicHealth(release, now)?.status, "passed");
  assert.equal(publicHealth(release, now + 37 * 3_600_000)?.status, "overdue");
  assert.equal(publicHealth({ ...release, health: undefined }, now), null);
  assert.equal(publicHealth(release, now - 600_000), null);
  assert.equal(isUpcoming({ meeting_date: "2026-12-20" }, now), true);
  assert.equal(isUpcoming({ meeting_date: "2026-12-20" }, Date.parse("2026-12-21T03:00:00Z")), true);
  assert.equal(isUpcoming({ meeting_date: "2027-01-01", meeting_status: "cancelled" }, now), false);
  const empty = { meetings_parsed: 134, notes: "Official calendar explicitly reports no upcoming events at https://tax.nv.gov/calendar/." };
  assert(calendarEvidence("nv-taxation-public-meetings", empty, 0).confirmedEmpty);
  assert(!calendarEvidence("nv-taxation-public-meetings", { ...empty, failures: 1 }, 0).confirmedEmpty);
  assert(!calendarEvidence(city.id, empty, 0).confirmedEmpty);
  assert(calendarEvidence(city.id, providers[0], 5, 0).boardMissing);
  fixture("events-runtime", [
    { ...events[0], governing_body: "Planning Commission" }, { ...events[0], meeting_status: "cancelled" },
    { ...events[1], meeting_summary: "Schedule checked on 2026-12-18. Private text" },
  ]);
  fixture("public-meeting-provider-report", [providers[0], { ...providers[1], notes: "Fetch failed 403 https://private.example/" }]);
  fixture("nevada-financial-records-runtime", { carson: { ...ledger, data: { ...data, latest: "2026-09-18" } }, washoe: { ...ledger, status: "held" } });
  fixture("dataops-pipeline-run", { completedAt: createdAt, environment: "private", stages: [{ status: "failed",
    commands: [{ status: "failed", command: ["node", "scripts/audit-upcoming-meeting-coverage.ts", "private"] }] }] });
  fixture("nevada-financial-coverage-audit", { ...audit, freshnessPassed: false, totals: { ...totals, sourceChecksDeferred: 242, sourcesUnavailable: 2 } });
  const result = get();
  assert.equal(result.complete, false);
  assert.equal(result.calendars.boards[0].status, "no_board_date");
  assert.equal(result.calendars.boards[1].status, "saved");
  assert.equal(result.calendars.boards[1].id, county.id);
  assert.equal(result.calendars.boards[1].reviewedOn, "2026-12-18");
  assert.equal(result.ledgers[0].ageDays, 93);
  assert.equal(result.ledgers[0].status, "lagging");
  assert.equal(result.ledgers[1].status, "held");
  assert.equal(result.finance?.deferred, 242);
  assert.equal(result.finance?.reports, null);
  assert.deepEqual(result.failures, ["Meeting calendars"]);
  assert.doesNotMatch(JSON.stringify(result), /private/i);
  fixture("nevada-financial-coverage-audit", { ...audit, coverageSha256: "0".repeat(64) });
  assert.equal(get().finance, null);
  const missing = buildSourceHealth(root, { createdAt, files: [] });
  assert.equal(missing.calendars.boards[0].count, null);
  assert.equal(missing.calendars.blocking, null);
  assert.equal(missing.finance, null);
  assert.equal(missing.ledgers[0].status, "unverified");
  assert.equal(missing.complete, false);
  writeFileSync(join(root, "data/generated/events-runtime.json"), "[]");
  assert.throws(get, /source_health_hash_mismatch/);
  console.log("Source health checks passed for failed retrieval, date boundaries, board identity, payment lag, missing amounts, stale releases, provenance and privacy.");
} finally {
  rmSync(root, { recursive: true, force: true });
}
