import assert from "node:assert/strict";
import { constants } from "node:buffer";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { buildAccountabilityGraph, type AccountabilityGraph, type BuildAccountabilityGraphInput } from "@/lib/community/accountability-graph";
import { readAccountabilityGraphSummary, writeAccountabilityGraph } from "@/lib/dataops/accountability-graph-file";
import { compactCivicRuntime } from "./compact-civic-runtime";

async function main() {
  const root = mkdtempSync(path.join(os.tmpdir(), "accountability-graph-file-"));
  const generated = path.join(root, "data/generated");
  mkdirSync(generated, { recursive: true });
  const file = path.join(generated, "accountability-graph.json");
  try {
    const card = (voteOutcome: string): BuildAccountabilityGraphInput["votingCards"][number] => ({
      id: voteOutcome, voteOutcome, title: "Public record · “line one”\nline two", agendaItemId: voteOutcome,
      meetingId: "board", jurisdiction: "Carson City", voteCount: { totalKnown: 0, display: "Unknown" },
      financialImpact: { estimatedAmount: 100, description: "Cost", raw: "$100" },
      relatedIssues: [], relatedOfficials: [], sourceReferences: [], confidence: 1,
      meeting: { id: "board", title: "Board meeting", date: "2026-11-17", href: "/events/board" },
    });
    const fixture = buildAccountabilityGraph({ meetings: [], votingCards: [card("approved"), card("unknown"), card("denied")], projects: [] });
    assert.equal(Object.values(fixture.communitySummaries).reduce((sum, row) => sum + row.spendingApproved, 0), 100);
    const { nodes, edges, ...summary } = fixture;
    for (const indent of [undefined, 2]) {
      writeFileSync(file, JSON.stringify(fixture, null, indent));
      assert.deepEqual(await readAccountabilityGraphSummary(file), summary, "Read legacy archived and compact graphs");
    }
    assert.deepEqual(writeAccountabilityGraph(file, fixture), summary);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), fixture, "Ordinary JSON clients see all nodes and edges");
    const ids: string[] = [];
    assert.deepEqual(await readAccountabilityGraphSummary(file, row => ids.push(row.id)), summary);
    assert.deepEqual(ids, nodes.map(row => row.id));
    const invalid = { ...fixture, nodes: [{ ...nodes[0], metadata: { impossible: BigInt(1) } }] };
    assert.throws(() => writeAccountabilityGraph(file, invalid));
    assert.equal(existsSync(`${file}.${process.pid}.tmp`), false);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), fixture, "A failed write leaves the previous graph untouched");

    // --large crosses the actual V8 single-string limit without allocating a
    // half-gigabyte JS string. Normal CI still crosses many read/write chunks.
    const large = process.argv.includes("--large");
    const count = large ? Math.ceil(constants.MAX_STRING_LENGTH / 16384) + 1 : 180;
    const payload = "x".repeat(16384);
    const graph: AccountabilityGraph = { ...summary, totals: { ...summary.totals, nodes: count, edges: 0 },
      nodes: Array.from({ length: count }, (_, i) => ({ id: String(i), type: "decision", label: payload, href: null })), edges: [] };
    writeAccountabilityGraph(file, graph);
    const bytes = statSync(file).size;
    if (large) assert.ok(bytes > constants.MAX_STRING_LENGTH);
    const sha = createHash("sha256");
    for await (const buffer of createReadStream(file)) sha.update(buffer);
    const before = sha.digest("hex");
    let seen = 0;
    await readAccountabilityGraphSummary(file, node => {
      assert.equal(node.id, String(seen++));
      assert.equal(node.label, payload);
    });
    assert.equal(seen, count);
    await compactCivicRuntime(root);
    const runtime = JSON.parse(readFileSync(path.join(generated, "accountability-graph-runtime.json"), "utf8"));
    assert.deepEqual(runtime, { ...summary, totals: graph.totals });
    const after = createHash("sha256");
    for await (const buffer of createReadStream(file)) after.update(buffer);
    assert.equal(after.digest("hex"), before);
    truncateSync(file, bytes - 8);
    await assert.rejects(compactCivicRuntime(root), "Truncation must fail before overwriting the summary");
    console.log(`Graph round trip and runtime compaction passed for ${bytes} bytes, ${count} nodes, V8 maximum string length ${constants.MAX_STRING_LENGTH}.`);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
