export const site = "https://www.directyourdemocracy.com";
export const description = "Direct Democracy helps Nevada residents follow local meetings, trace public spending, compare officials and share their views on civic questions.";
export const scope = "Search public agendas, named votes by officials, campaign disclosures and reviewed spending timelines. Compare two to four filings. The guide lists coverage by jurisdiction and source. Other sections are links for residents.";
export const guidance = [
  "Civic votes express residents’ views. Only official election authorities can accept ballots or certify election results.",
  "Agenda items are proposals. Attribute a vote to an official only when the minutes name that person. A partial roll call cannot establish how the remaining members voted.",
  "A filing describes a particular reporting window. Keep amendments, missing amounts and differing periods visible. A filer may be an officeholder outside a current race.",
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
  ["Voices", "/voices", "Explore public civic résumés, follow contributors and learn about public service."],
  ["Credibility history", "/credibility", "Compare dated campaign promises with individual votes, official actions and documented outcomes. Read the limits for each comparison."],
  ["Statement checks", "/statements", "Compare published statements with citations. Community ratings describe how members interpret the evidence."],
  ["Debates", "/debates", "Read written debates or watch local video debates."],
  ["Take action", "/take-action", "Find ways to participate, from petitions to running for office."],
  ["Text debates", "/discussions", "Read public conversations and sign in to participate."],
  ["Community groups", "/groups", "Organize around local issues and self-reported affiliations. Members can follow events, decisions, petitions and other updates in the site inbox."],
  ["Explore", "/explore", "Browse topics, communities, services and organizations."],
].map(([title, path, purpose]) => ({ title, url: site + path, purpose }));

export const paths = {
  guide: "/ai", overview: "/llms.txt", catalog: "/.well-known/ai-catalog.json", ard: "/.well-known/ard.json",
  skills: "/.well-known/agent-skills/index.json", skill: "/.well-known/agent-skills/direct-democracy/SKILL.md",
  plugin: "/ai/direct-democracy.zip", serverCard: "/mcp/server-card", mcp: "/mcp",
  agendas: "/api/ai/agendas", votes: "/api/ai/official-votes", campaigns: "/api/ai/campaigns", compare: "/api/ai/compare",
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
      ["Meeting agendas", site + paths.agendas, "Search by jurisdiction, meeting ID, date or topic. Follow the agenda URL for the full packet."],
      ["Official votes", site + paths.votes, "Use official for a name and meetingId for a specific meeting. Results exclude residents’ answers."],
      ["Campaign finance", site + paths.campaigns, "Find reports by candidate or contributor. Read the time window and source."],
      ["Candidate comparisons", site + paths.schema, "Call " + paths.compare + " with ids set to two to four comma-separated candidateId values from campaign results."],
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
