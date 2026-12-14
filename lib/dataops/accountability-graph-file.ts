import { closeSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { AccountabilityGraph, AccountabilityGraphNode } from "@/lib/community/accountability-graph";

type Summary = Omit<AccountabilityGraph, "nodes" | "edges">;

// The archive is still one ordinary JSON object. Keep the header and every
// node/edge on independent lines so no step needs a V8-sized graph string.
const prefix = '{\n"generatedAt":';
export function writeAccountabilityGraph(file: string, graph: AccountabilityGraph): Summary {
  const { nodes, edges, generatedAt, sourceArtifacts, totals, communitySummaries } = graph;
  const summary = { generatedAt, sourceArtifacts, totals, communitySummaries };
  const temp = `${file}.${process.pid}.tmp`;
  const fd = openSync(temp, "wx");
  try {
    try {
      let chunk = "{\n" + JSON.stringify(summary).slice(1, -1) + ",\n";
      for (const [name, rows] of [["nodes", nodes], ["edges", edges]] as const) {
        chunk += `"${name}":[\n`;
        for (const [index, row] of rows.entries()) {
          chunk += JSON.stringify(row) + (index + 1 === rows.length ? "\n" : ",\n");
          if (chunk.length >= 1_048_576) {
            writeFileSync(fd, chunk);
            chunk = "";
          }
        }
        chunk += name === "nodes" ? "],\n" : "]\n";
      }
      writeFileSync(fd, chunk + "}\n");
    } finally { closeSync(fd); }
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
  return summary;
}

export async function readAccountabilityGraphSummary(file: string, visitNode?: (node: AccountabilityGraphNode) => void): Promise<Summary> {
  const start = Buffer.alloc(prefix.length);
  const fd = openSync(file, "r");
  try { readSync(fd, start); } finally { closeSync(fd); }
  if (start.toString() !== prefix) {
    // Legacy snapshots predate the line-oriented writer.
    const graph: AccountabilityGraph = JSON.parse(readFileSync(file, "utf8"));
    if (visitNode) graph.nodes.forEach(visitNode);
    const { generatedAt, sourceArtifacts, totals, communitySummaries } = graph;
    return { generatedAt, sourceArtifacts, totals, communitySummaries };
  }
  const stream = createReadStream(file, { encoding: "utf8" });
  try {
    const lines = createInterface({ input: stream, crlfDelay: Infinity })[Symbol.asyncIterator]();
    const take = async (): Promise<string> => {
      const next = await lines.next();
      if (next.done) throw new Error("truncated_accountability_graph");
      return next.value;
    };
    const expectLine = async (expected: string) => {
      if (await take() !== expected) throw new Error("invalid_accountability_graph_structure");
    };
    await expectLine("{");
    const header = await take();
    if (!header.endsWith(",")) throw new Error("invalid_accountability_graph_header");
    const summary: Summary = JSON.parse(`{${header.slice(0, -1)}}`);
    for (const key of ["nodes", "edges"] as const) {
      await expectLine(`"${key}":[`);
      const count = summary.totals[key];
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("invalid_accountability_graph_count");
      for (let i = 0; i < count; i++) {
        const line = await take();
        if (line.endsWith(",") !== (i + 1 < count)) throw new Error("invalid_accountability_graph_length");
        const record = JSON.parse(i + 1 === count ? line : line.slice(0, -1));
        if (key === "nodes") visitNode?.(record);
      }
      await expectLine(key === "nodes" ? "]," : "]");
    }
    await expectLine("}");
    if (!(await lines.next()).done) throw new Error("unexpected_accountability_graph_data");
    return summary;
  } finally { stream.destroy(); }
}
