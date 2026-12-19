import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import * as route from "../app/mcp/route";
import { GET as agendas } from "../app/api/ai/agendas/route";
import { GET as votes } from "../app/api/ai/official-votes/route";
import { GET as campaigns } from "../app/api/ai/campaigns/route";
import { GET as compare } from "../app/api/ai/compare/route";
import { handleMcp } from "../lib/ai/mcp";
import { paths } from "../lib/ai/site";

const endpoint = new URL("https://www.directyourdemocracy.com/mcp");
const headers = { accept: "application/json, text/event-stream", "content-type": "application/json" };
const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
const calls: string[] = [];
const record = { id: "example", source: "https://example.org/record" };
const catalog = {
  async getSiteGuide() { calls.push("guide"); return { title: "Example guide" }; },
  async searchRecords(options: { query?: string; jurisdiction?: string; limit: number }) {
    calls.push("search");
    return { options, items: [record] };
  },
  async getRecord(id: string) {
    calls.push("record");
    if (id === "unavailable") throw new Error("internal-only details");
    return id === record.id ? record : null;
  },
  async searchAgendas(options: object) { calls.push("agendas"); return { options, category: "agendas" }; },
  async searchVotes(options: object) { calls.push("votes"); return { options, category: "votes" }; },
  async searchCampaigns(options: object) { calls.push("campaigns"); return { options, category: "campaigns" }; },
  async compareCandidates({ ids }: { ids: string[] }) {
    calls.push("compare");
    return ids.includes("missing") ? null : { ids };
  },
};

async function testClient() {
  // Exercise the actual SDK transports without network, credentials or storage.
  const replies: number[] = [];
  const client = new Client({ name: "public-catalog-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch: async (url, init) => {
      assert.equal(String(url), endpoint.href);
      const request = new Request(url, init);
      const response = await handleMcp(request, catalog);
      assert.equal(response.headers.get("mcp-session-id"), null);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("cache-control"), "no-store");
      replies.push(response.status);
      return response;
    },
  });
  try {
    await client.connect(transport);
    assert.deepEqual(client.getServerVersion(), { name: "direct-democracy", title: "Direct Democracy", version: "1.1.0" });
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ["compare_candidates", "get_record", "get_site_guide",
      "search_agendas", "search_campaigns", "search_official_votes", "search_records"]);
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true);
      assert.equal(t.annotations?.destructiveHint, false);
      assert.equal(t.inputSchema.additionalProperties, false);
    }
    assert.ok(replies.includes(202), "initialized notification must be accepted");
    const guide = CallToolResultSchema.parse(await client.callTool({ name: "get_site_guide" }));
    assert.deepEqual(guide.structuredContent, { title: "Example guide" });
    const all = await client.callTool({ name: "search_records" });
    assert.deepEqual(all.structuredContent, { options: { limit: 10 }, items: [record] });
    const options = { query: "regional", jurisdiction: "Washoe County", limit: 20 };
    const search = await client.callTool({ name: "search_records", arguments: options });
    assert.deepEqual(search.structuredContent, { options, items: [record] });
    const result = await client.callTool({ name: "get_record", arguments: { id: record.id } });
    assert.deepEqual(result.structuredContent, record);
    assert.deepEqual(result.content, [{ type: "text", text: JSON.stringify(record) }]);
    for (const [name, category, args] of [
      ["search_agendas", "agendas", { meetingId: "a".repeat(240) }],
      ["search_official_votes", "votes", { meetingId: "meeting-1", official: "a".repeat(100) }],
      ["search_campaigns", "campaigns", { candidateId: "a".repeat(100) }],
    ] as const) {
      const basic = await client.callTool({ name });
      assert.deepEqual(basic.structuredContent, { category, options: { limit: 10 } });
      const filtered = await client.callTool({ name, arguments: { ...options, ...args } });
      assert.deepEqual(filtered.structuredContent, { category, options: { ...options, ...args } });
    }
    for (const ids of [["a", "b"], ["a", "b", "c", "d"]]) {
      assert.deepEqual((await client.callTool({ name: "compare_candidates", arguments: { ids } })).structuredContent, { ids });
    }
    const error = await client.callTool({ name: "compare_candidates", arguments: { ids: ["a", "missing"] } });
    assert.equal(error.isError, true);
    assert.match(JSON.stringify(error.content), /search_campaigns/);
    for (const id of ["missing", "unavailable"]) {
      const error = await client.callTool({ name: "get_record", arguments: { id } });
      assert.equal(error.isError, true);
      assert.doesNotMatch(JSON.stringify(error), /internal-only details/);
    }
    const before = calls.length;
    for (const [name, args] of [
      ["get_site_guide", { unexpected: true }], ["get_record", {}], ["get_record", { id: " " }],
      ["get_record", { id: "a".repeat(101) }], ["search_records", { query: "a".repeat(101) }],
      ["search_records", { jurisdiction: "a".repeat(81) }], ["search_records", { limit: -1 }],
      ["search_records", { limit: 21 }], ["search_records", { limit: 2.5 }], ["search_records", { limit: "1" }],
      ["search_agendas", { meetingId: "a".repeat(241) }], ["search_agendas", { official: "a" }],
      ["search_official_votes", { official: "a".repeat(101) }], ["search_official_votes", { userId: "a" }],
      ["search_campaigns", { candidateId: "a".repeat(101) }], ["search_campaigns", { limit: 0 }],
      ["compare_candidates", { ids: ["a"] }], ["compare_candidates", { ids: ["a", "b", "c", "d", "e"] }],
      ["compare_candidates", { ids: ["a", "a"] }], ["compare_candidates", { ids: ["a", "a".repeat(101)] }],
      ["compare_candidates", { ids: "a,b" }], ["compare_candidates", { ids: ["a", "other/id"] }],
      ["unknown_tool", {}],
    ] as const) {
      assert.equal((await client.callTool({ name, arguments: args })).isError, true);
    }
    assert.equal(calls.length, before, "invalid arguments must never reach the catalog");
  } finally {
    await client.close();
  }
}

async function testHttp() {
  const send = (body = ping, extra: Record<string, string> = {}, url = endpoint.href) =>
    handleMcp(new Request(url, { method: "POST", headers: { ...headers, ...extra }, body }), catalog);
  const before = calls.length;
  for (const origin of ["null", "", "https://other.example", "https://directyourdemocracy.com.other.example",
    "https://www.directyourdemocracy.com/path", "https://unknown-preview.vercel.app", "http://localhost:3000"]) {
    assert.equal((await send(ping, { origin })).status, 403);
  }
  const local = "http://127.0.0.1:8022";
  assert.equal((await send(ping, { origin: local }, local + "/mcp")).status, 200);
  assert.equal((await send(ping, { origin: "http://localhost:8022" }, local + "/mcp")).status, 403);
  const untrusted = "https://other.example";
  assert.equal((await send(ping, { origin: untrusted, "x-forwarded-host": "other.example" }, untrusted + "/mcp")).status, 403);
  assert.equal((await send(ping, { origin: endpoint.origin })).status, 200);
  assert.equal((await send(ping, { accept: "application/json" })).status, 406);
  assert.equal((await send(ping, { "content-type": "text/plain" })).status, 415);
  assert.equal((await send(ping, { "mcp-protocol-version": "unrecognized" })).status, 400);
  assert.equal((await send("not JSON")).status, 400);
  assert.equal((await send("[" + ping + "]")).status, 400);
  assert.equal((await send(ping, { "content-length": "32769" })).status, 413);
  assert.equal((await send("é".repeat(17000))).status, 413, "measure bytes even without Content-Length");
  for (const method of ["GET", "DELETE", "OPTIONS", "HEAD"]) {
    const response = await handleMcp(new Request(endpoint, { method }), catalog);
    assert.equal(response.status, method === "OPTIONS" ? 204 : 405);
    assert.match(response.headers.get("allow") ?? "", /POST/);
    const foreign = new Request(endpoint, { method, headers: { origin: untrusted } });
    assert.equal((await handleMcp(foreign, catalog)).status, 403);
  }
  assert.equal(calls.length, before);
  const concurrent = await Promise.all([send(), send()]);
  for (const response of concurrent) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { jsonrpc: "2.0", id: 1, result: {} });
  }
}

async function testRoute() {
  // Exercise the exported Next handlers and the checked-in public snapshot too.
  const client = new Client({ name: "public-route-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch: async (url, init) => {
      const request = new Request(url, init);
      return request.method === "POST" ? route.POST(request) : route.GET(request);
    },
  });
  try {
    await client.connect(transport);
    const guide = CallToolResultSchema.parse(await client.callTool({ name: "get_site_guide" }));
    assert.equal(guide.structuredContent?.name, "Direct Democracy");
    const results = CallToolResultSchema.parse(await client.callTool({
      name: "search_records", arguments: { jurisdiction: "Washoe County", limit: 1 },
    }));
    const records = results.structuredContent?.records;
    assert.ok(Array.isArray(records) && records.length === 1);
    const { id } = records[0];
    const item = CallToolResultSchema.parse(await client.callTool({ name: "get_record", arguments: { id } }));
    assert.equal(item.structuredContent?.id, id);
    assert.ok(Array.isArray(item.structuredContent?.events));
    async function parity(name: string, args: Record<string, unknown>, path: string, get: typeof agendas) {
      const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
      assert.ok(!result.isError, name);
      const url = new URL(path, endpoint);
      for (const [key, value] of Object.entries(args)) url.searchParams.set(key, String(value));
      const response = await get(new Request(url));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.deepEqual(result.structuredContent, data, name);
      assert.deepEqual(result.content, [{ type: "text", text: JSON.stringify(data) }]);
      return data;
    }
    const choices = await parity("search_official_votes", { official: "Giomi", limit: 1 }, paths.votes, votes);
    const choice = choices.records[0];
    assert.ok(choice.sourceUrl.startsWith("https://"));
    const listing = await parity("search_agendas", { meetingId: choice.meetingId }, paths.agendas, agendas);
    assert.equal(listing.records[0].agendaUrl, choice.agendaUrl);
    const reports = await parity("search_campaigns", { limit: 2 }, paths.campaigns, campaigns);
    const ids = reports.records.map((r: { candidateId: string }) => r.candidateId);
    assert.equal(ids.length, 2);
    const report = await parity("search_campaigns", { candidateId: ids[0] }, paths.campaigns, campaigns);
    assert.deepEqual(report.records, [reports.records[0]]);
    const comparison = await parity("compare_candidates", { ids }, paths.compare, compare);
    assert.deepEqual(comparison.candidates, reports.records);
  } finally {
    await client.close();
  }
}

async function main() {
  await testClient();
  await testHttp();
  await testRoute();
  console.log("MCP SDK interoperability, tool limits, error handling, origins and stateless HTTP checks passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
