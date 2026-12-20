import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readPublicHealth } from "@/lib/dataops/public-health";
import { buildStateEvidence } from "./state-evidence";

export async function readStateEvidence() {
  const release = await readPublicHealth();
  if (!release) return { release: null, ...buildStateEvidence() };
  try {
    const bytes = await readFile(join(process.cwd(), "data/generated/nevada-financial-coverage.json"));
    if (!release.health.finance ||
        createHash("sha256").update(bytes).digest("hex") !== release.health.evidence["nevada-financial-coverage"]) return null;
    const data = buildStateEvidence(JSON.parse(bytes.toString("utf8")));
    const expected = release.health.finance.state;
    if (expected && (expected.digest !== data.summary.digest ||
        (expected.cumulative && expected.cumulative.digest !== data.summary.cumulative.digest))) return null;
    return { release: { id: release.id, createdAt: release.createdAt, status: release.status }, ...data };
  } catch {
    return null;
  }
}
