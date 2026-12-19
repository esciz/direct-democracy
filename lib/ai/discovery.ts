import { paths, site } from "./site";

const server = "Search agendas, named votes, campaigns and payments. Compare candidate funding records.";
const questions = [
  "What did Carson City approve for Lumos and how much has the city paid?",
  "Which agenda items and named votes appear in the minutes?",
  "Can I compare two candidates’ campaign spending over the same period?",
  "Which Washoe County timelines include campaign filings and board actions?",
];

export const serverCard = {
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "com.directyourdemocracy/direct-democracy",
  title: "Direct Democracy",
  description: server, websiteUrl: site + paths.guide, version: "1.1.0",
  remotes: [{ type: "streamable-http", url: site + paths.mcp, supportedProtocolVersions: ["2025-11-25"] }],
};

function entry(key: string, type: string, displayName: string, description: string, path: string, representativeQueries: string[]) {
  return {
    "@context": "https://agenticresourcediscovery.org/context/v1",
    identifier: "urn:air:www.directyourdemocracy.com:" + key,
    type, displayName, description, url: site + path, representativeQueries,
  };
}

export const catalog = {
  specVersion: "1.0",
  entries: [
    entry("research-server", "application/mcp-server-card+json", "Direct Democracy MCP", server, paths.serverCard, questions),
    entry("research-skill", "application/agent-skills+md", "Research public spending", "Read a civic timeline, cite the sources and explain missing evidence.", paths.skill, [
      "How do I distinguish a payment from an approved contract?",
      "How can I check a campaign contribution against a board decision?",
    ]),
    entry("research-plugin", "application/agent-plugins+zip", "Direct Democracy plugin", "Connect a compatible assistant to read-only civic records and the research skill.", paths.plugin, [
      "How can I connect an assistant to Direct Democracy?",
      "Where can I get the Nevada civic research plugin?",
    ]),
    entry("research-api", "application/vnd.oai.openapi+json", "Civic research API", "Look up public cases, sources and coverage over HTTPS.", paths.schema, questions),
  ],
};
