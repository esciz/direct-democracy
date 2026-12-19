/** Read-only smoke test for a running development server or the canonical deployment. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { strFromU8, unzipSync } from "fflate";
import { paths, site } from "../lib/ai/site";

async function main() {
  const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000").origin;
  assert.ok(base === site || ["127.0.0.1", "localhost"].includes(new URL(base).hostname));
  async function read(path: string) {
    const r = await fetch(base + path, { redirect: "error", signal: AbortSignal.timeout(20000) });
    assert.equal(r.status, 200, path);
    assert.doesNotMatch(r.headers.get("x-robots-tag") ?? "", /noindex/i, path);
    return r;
  }
  const catalog = await (await read(paths.catalog)).json();
  assert.deepEqual(catalog, await (await read(paths.ard)).json());
  assert.match(await (await read(paths.overview)).text(), /^# Direct Democracy/);
  const card = await (await read(paths.serverCard)).json();
  assert.equal(card.remotes[0].url, site + paths.mcp);
  const zip = unzipSync(new Uint8Array(await (await read(paths.plugin)).arrayBuffer()));
  const config = JSON.parse(strFromU8(zip["mcp.json"])).mcpServers["direct-democracy"];
  assert.equal(config.url, card.remotes[0].url);
  const index = await (await read(paths.skills)).json();
  const skill = await (await read(paths.skill)).text();
  assert.equal(skill, strFromU8(zip["skills/direct-democracy/SKILL.md"]));
  assert.equal(index.skills[0].digest, "sha256:" + createHash("sha256").update(skill).digest("hex"));
  const client = new Client({ name: "direct-democracy-read-check", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(new URL(config.url).pathname, base)));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ["get_record", "get_site_guide", "search_records"]);
    assert.ok(tools.every(t => t.annotations?.readOnlyHint && t.annotations.destructiveHint === false));
    async function call(name: string, args: Record<string, unknown>, path: string) {
      const response = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
      assert.ok(!response.isError, name);
      const json = await (await read(path)).json();
      assert.deepEqual(response.structuredContent, json);
      return json;
    }
    const guide = await call("get_site_guide", {}, paths.siteGuide);
    let events = 0;
    for (const [jurisdiction, query] of [["carson", "Carmine Street work"], ["washoe", "Plenium"]]) {
      const params = new URLSearchParams({ jurisdiction, query });
      const { records } = await call("search_records", { jurisdiction, query }, paths.records + "?" + params);
      const { id } = records[0];
      assert.equal(records[0].jurisdiction, jurisdiction);
      const record = await call("get_record", { id }, paths.records + "/" + encodeURIComponent(id));
      assert.ok(record.events.length && record.events.every((event: {sources: unknown[]}) => event.sources.length));
      events += record.events.length;
    }
    console.log("Catalog, plugin, skill and MCP client passed. Matched REST results for both example cases.", { events, release: guide.release?.createdAt });
  } finally {
    await client.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
