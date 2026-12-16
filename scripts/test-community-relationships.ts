import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

async function test() {
  const root = process.cwd();
  const tmp = mkdtempSync(path.join(os.tmpdir(), "community-relationships-"));
  try {
    const dir = path.join(tmp, "data/generated");
    mkdirSync(dir, { recursive: true });
    const rows = Array.from({ length: 42 }, (_, index) => ({
      id: "item-" + index, communityId: "carson-city", title: "City business",
      source_url: "https://example.org/minutes/" + index,
    }));
    const duplicate = { ...rows[40], source_url: "https://example.org/duplicate" };
    const inferred = { ...rows[40], communityId: "", title: "Carson City" };
    writeFileSync(path.join(dir, "public-meeting-items.json"), JSON.stringify([...rows, duplicate, inferred, inferred]));
    writeFileSync(path.join(dir, "current-officials-runtime.json"), JSON.stringify({ records: [rows[0]] }));
    process.chdir(tmp);
    await import("./generate-nevada-community-relationships");
    const file = JSON.parse(readFileSync(path.join(dir, "nevada-community-relationships.json"), "utf8"));
    const city = file.communities["carson-city"];
    // Different link types and domains are distinct. The same document in
    // either domain still has just one ID per community.
    assert.deepEqual(city.recordIds.agendaItems, [...rows.map(row => row.id), inferred.id]);
    assert.deepEqual(city.recordIds.officialActionRecords, [rows[0].id]);
    assert.equal(city.counts.agendaItems, rows.length + 1);
    assert.equal(city.counts.sourceDocuments, rows.length);
    assert.equal(new Set(city.recordIds.sourceDocuments).size, rows.length);
    assert.deepEqual(city.records.agendaItems.map((r: { id: string }) => r.id), city.recordIds.agendaItems.slice(0, 8));
    assert.deepEqual(city.records.sourceDocuments.map((r: { id: string }) => r.id), city.recordIds.sourceDocuments.slice(0, 25));
    assert.ok(!("seen" in city) && !("seenDocuments" in city));
    console.log("Community indexes preserve distinct links, ordered IDs, counts and bounded previews.");
  } finally {
    process.chdir(root);
    rmSync(tmp, { force: true, recursive: true });
  }
}

void test();
