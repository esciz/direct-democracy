export const site = "https://www.directyourdemocracy.com";
export const description = "Direct Democracy helps Nevada residents follow local meetings, trace public spending, compare officials and share their views on civic questions.";
export const scope = "The research tools cover reviewed public accountability timelines. Other sections are links for residents. Coverage varies by place and date.";
export const guidance = [
  "Civic votes express residents’ views. Only official election authorities can accept ballots or certify election results.",
  "Separate proposed spending, approvals, contracts, invoices and payments. Check dates, amounts and references before comparing them. Missing payment evidence leaves the amount unknown.",
  "Cite the underlying documents. Keep conflicts and missing evidence visible. A shared name or timing alone cannot establish ownership, influence or an individual vote.",
  "The public tools are read-only. They have no member profiles, messages, personal voting histories or account actions.",
];
export const sections = [
  ["Civic brief", "/", "Start with local priorities and ways to participate."],
  ["Meetings", "/events?source=official", "Find public agendas, meeting times and ways to attend."],
  ["Voting", "/voting", "Anyone can read questions. Sign in and meet verification requirements to record a response."],
  ["Accountability", "/accountability", "Explore spending, campaign funding and public decisions."],
  ["Evidence timelines", "/accountability?view=timeline", "Compare contributions, board votes, contracts, invoices and payments."],
  ["Sources", "/records", "Check supporting filings, contracts and payment records."],
  ["Officials", "/officials", "Find elected representatives and their public records."],
  ["Elections", "/elections", "Review races, candidates and election information."],
  ["Voices", "/voices", "Discover local contributors and pathways to public service."],
  ["Debates", "/debates", "Explore video debates on local issues."],
  ["Take action", "/take-action", "Find ways to participate, from petitions to running for office."],
  ["Explore", "/explore", "Browse topics, communities, services and organizations."],
].map(([title, path, purpose]) => ({ title, url: site + path, purpose }));

export const paths = {
  guide: "/ai", overview: "/llms.txt", catalog: "/.well-known/ai-catalog.json", ard: "/.well-known/ard.json",
  skills: "/.well-known/agent-skills/index.json", skill: "/.well-known/agent-skills/direct-democracy/SKILL.md",
  plugin: "/ai/direct-democracy.zip", serverCard: "/mcp/server-card", mcp: "/mcp",
  schema: "/openapi.json", siteGuide: "/api/ai/guide", records: "/api/ai/records",
} as const;

export function overview() {
  const lines = (items: string[][]) => items.map(([name, url, note]) =>
    "- [" + name + "](" + url + ") " + note).join("\n");
  return [
    "# Direct Democracy", "> " + description, scope, ...guidance,
    "## Public research",
    lines([
      ["Site guide", site + paths.siteGuide, "Check current jurisdiction IDs, case counts and data release status."],
      ["Reviewed cases", site + paths.records + "?limit=20", "Search by company, name or reference. Use the returned ID for details."],
      ["OpenAPI", site + paths.schema, "Read the request and response formats."],
      ["MCP server card", site + paths.serverCard, "Connect to " + site + paths.mcp + " using Streamable HTTP."],
      ["Research skill", site + paths.skill, "Trace a decision through the supporting evidence."],
      ["Agent catalog", site + paths.catalog, "Discover the skill, plugin and server."],
      ["Connection guide", site + paths.guide, "Find setup instructions and a worked example."],
    ]),
    "## Resident destinations", lines(sections.map(s => [s.title, s.url, s.purpose])),
  ].join("\n\n") + "\n";
}
