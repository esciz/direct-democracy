import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import robots from "../app/robots";
import { GET as readArd } from "../app/.well-known/ard.json/route";
import { GET as readCatalog } from "../app/.well-known/ai-catalog.json/route";
import { GET as readCard } from "../app/mcp/server-card/route";
import { GET as readSpec } from "../app/openapi.json/route";
import { GET as readGuide } from "../app/api/ai/guide/route";
import { GET as search } from "../app/api/ai/records/route";
import { GET as record } from "../app/api/ai/records/[id]/route";
import { paths, site, overview } from "../lib/ai/site";
import { skillIndex, skillText, pluginZip } from "../lib/ai/plugin";

async function verify() {
  const catalog = await readCatalog().json();
  assert.deepEqual(catalog, await readArd().json());
  assert.equal(new Set(catalog.entries.map((e: {identifier: string}) => e.identifier)).size, 4);
  assert.deepEqual(catalog.entries.map((e: {url: string}) => e.url).sort(),
    [paths.serverCard, paths.skill, paths.plugin, paths.schema].map(path => site + path).sort());
  for (const entry of catalog.entries) {
    assert.ok(entry.type && entry.displayName && entry.representativeQueries.length >= 2);
    assert.ok(entry.identifier.startsWith("urn:air:www.directyourdemocracy.com:"));
  }
  const card = await readCard().json();
  assert.equal(card.remotes[0].url, site + paths.mcp);
  assert.equal(card.remotes[0].type, "streamable-http");

  const zip = unzipSync(pluginZip());
  const files = Object.keys(zip).sort();
  assert.deepEqual(files, [".codex-plugin/plugin.json", ".mcp.json", "mcp.json", "plugin.json",
    "skills/direct-democracy/SKILL.md", "skills/direct-democracy/agents/openai.yaml"].sort());
  for (const filename of [".mcp.json", "mcp.json"]) {
    const config = JSON.parse(strFromU8(zip[filename]));
    assert.deepEqual(Object.keys(config.mcpServers), ["direct-democracy"]);
    assert.equal(config.mcpServers["direct-democracy"].url, card.remotes[0].url);
  }
  const skill = skillIndex().skills[0];
  assert.equal(skill.url, paths.skill);
  assert.equal(skill.name, JSON.parse(strFromU8(zip["plugin.json"])).name);
  const markdown = strFromU8(zip["skills/direct-democracy/SKILL.md"]);
  assert.equal(markdown, skillText());
  assert.equal(skill.digest, "sha256:" + createHash("sha256").update(markdown).digest("hex"));
  const rules = robots().rules;
  assert.ok(Array.isArray(rules) && rules.length === 1 && rules[0].disallow === "/");
  assert.deepEqual(rules[0].allow, [...Object.values(paths).map(path => path + "$"), ...Object.values(paths).filter(path => path.startsWith("/api/ai/")).map(path => path + "?"), paths.records + "/"]);
  assert.ok(overview().startsWith("# Direct Democracy\n\n> "));
  const spec = await readSpec().json();
  assert.deepEqual(Object.values(spec.paths).map(entry => {
    assert.deepEqual(Object.keys(entry as object), ["get"]);
    return (entry as {get: {operationId:string}}).get.operationId;
  }).sort(), ["compare_candidates", "get_record", "get_site_guide", "search_agendas", "search_campaigns", "search_official_votes", "search_records"]);
  const guide = await (await readGuide()).json();
  assert.ok(guide.coverage.length > 0);
  for (const section of guide.sections) assert.ok(overview().includes(section.url));
  const query = (filters: string) => search(new Request(site + paths.records + "?" + filters));
  for (const invalid of ["limit=0", "limit=21", "limit=2.4", "limit=2&limit=3", "query=" + "a".repeat(101), "userId=test"]) {
    assert.equal((await query(invalid)).status, 400);
  }
  const result = await (await query("jurisdiction=carson&query=Lumos&limit=1")).json();
  assert.equal(result.records[0].id, "carson:lumos");
  const lookup = (id: string) => record(new Request(site + paths.records + "/" + encodeURIComponent(id)), { params: Promise.resolve({ id }) });
  assert.equal((await lookup("carson:unpublished")).status, 404);
  const item = await (await lookup(result.records[0].id)).json();
  assert.ok(item.events.some((e: {kind:string}) => e.kind === "payment"));
  assert.ok(item.gaps.length > 0);
  console.log("AI discovery, standalone skill, plugin contents, documentation and read-only API passed.");
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
