import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { description, guidance, paths, scope, sections, site } from "./site";
import * as records from "./records";

async function release() {
  try {
    const data = JSON.parse(await readFile(join(process.cwd(), "data/generated/civic-data-release.json"), "utf8"));
    if (/^[a-f0-9]{64}$/.test(data.id) && typeof data.createdAt === "string" && Number.isFinite(Date.parse(data.createdAt))) {
      return { id: data.id, createdAt: data.createdAt, coverageComplete: data.coverageComplete === true };
    }
  } catch {
    // A local or offline build can have only the checked-in timeline snapshot.
  }
  return null;
}

export async function getSiteGuide() {
  return {
    name: "Direct Democracy", url: site, description, scope, guidance, sections,
    coverage: records.coverage(), release: await release(),
    freshness: "Release time describes the data package. Check event dates and sources for each case. A null release means the package date is unavailable.",
    research: { documentation: site + paths.guide, openapi: site + paths.schema, mcp: site + paths.mcp },
  };
}

export async function searchRecords(options: { query?: string; jurisdiction?: string; limit?: number } = {}) {
  return {
    scope, records: records.searchRecords(options),
    note: "Results are limited. Narrow by jurisdiction or keyword and use get_record with the returned ID for evidence. An empty list establishes no conclusion about activity.",
  };
}

export async function getRecord(id: string) {
  return records.getRecord(id);
}
