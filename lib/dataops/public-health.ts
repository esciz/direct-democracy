import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SourceHealth } from "@/scripts/source-health";

export function publicHealth(release: { id: string; createdAt: string; sourceCommit: string; coverageComplete: boolean; health?: SourceHealth }, now = Date.now()) {
  const { id, createdAt, sourceCommit, coverageComplete, health } = release;
  const age = now - Date.parse(createdAt);
  if (!/^[a-f0-9]{64}$/.test(id) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sourceCommit) ||
      !Number.isFinite(age) || age < -300_000 || typeof coverageComplete !== "boolean" || health?.schema !== 1 ||
      !Array.isArray(health.ledgers) || !Array.isArray(health.calendars?.boards) || !Array.isArray(health.calendars?.gaps)) return null;
  // Allow the daily collector time to finish. Re-evaluate even if no build runs.
  const status = age > 36 * 3_600_000 ? "overdue" : health.complete && coverageComplete ? "passed" : "partial";
  return { id, createdAt, sourceCommit, coverageComplete, status, health };
}

export async function readPublicHealth() {
  try {
    return publicHealth(JSON.parse(await readFile(join(process.cwd(), "data/generated/civic-data-release.json"), "utf8")));
  } catch {
    return null;
  }
}
