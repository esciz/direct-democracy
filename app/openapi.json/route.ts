import { publicJson } from "@/lib/ai/http";
import { paths, site, scope } from "@/lib/ai/site";

const text = { type: "string" };
const url = { type: "string", format: "uri" };
const count = { type: "integer", minimum: 0 };
const id = { type: "string", pattern: "^[a-z][a-z0-9-]*:[a-z0-9-]+$", maxLength: 100, example: "carson:lumos" };
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const list = (items: object) => ({ type: "array", items });
const object = (properties: Record<string, object>, required = Object.keys(properties)) => ({ type: "object", properties, required });
const response = (description: string, name: string) => ({ description, content: { "application/json": { schema: ref(name) } } });

const nullableText = { type: ["string", "null"] };
const amount = { type: "integer", description: "US cents" };
const bool = { type: "boolean" };
const query = (name: string, maxLength: number) => ({ name, in: "query", schema: { ...text, maxLength } });
const meeting = { meetingId: text, jurisdiction: text, body: text, date: { ...text, format: "date" }, url };
const item = { title: text, item: nullableText, page: { type: ["integer", "null"] } };
const vote = { ...meeting, ...item, official: text, vote: { enum: ["Yes", "No", "Abstained"] }, sourceUrl: url, agendaUrl: nullableText, tally: nullableText };
const report = {
  candidateId: text, name: text, office: text, jurisdiction: text, jurisdictionName: text,
  profileType: { enum: ["candidate", "official", "filing"] }, sourceKind: text, sourceUrl: url, url, period: text,
  cycle: { type: ["integer", "null"] }, periodStart: nullableText, periodEnd: nullableText, checkedOn: nullableText, freshness: nullableText,
  raisedCents: amount, spentCents: amount, cashOnHandCents: { type: ["integer", "null"] },
  donors: list(object({ name: text, cents: amount, type: text, date: text, row: count, entry: count }, ["name", "cents", "type"])),
  donorsWithheld: bool,
};
const results = (name: string) => object({ records: list(ref(name)), total: count, truncated: bool, note: text });
function search(operationId: string, summary: string, name: string, extras: object[]) {
  return { get: {
    operationId, summary,
    parameters: [query("query", 100), query("jurisdiction", 80), ...extras,
      { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } }],
    responses: { 200: response("Matching records and coverage limits", name), 400: response("Invalid filters", "Error") },
  } };
}

export const dynamic = "force-static";
export function GET() {
  return publicJson({
    openapi: "3.1.0",
    info: { title: "Direct Democracy public research", version: "1.1.0", description: scope },
    servers: [{ url: site }],
    paths: {
      [paths.siteGuide]: {
        get: {
          operationId: "get_site_guide", summary: "Find site sections, coverage, jurisdiction IDs and evidence limits",
          responses: { 200: response("Current public coverage", "Guide") },
        },
      },
      [paths.records]: search("search_records", "Find reviewed timelines by name or reference", "Results", []),
      [paths.agendas]: search("search_agendas", "Find official agenda links and selected agenda items", "Agendas", [query("meetingId", 240)]),
      [paths.votes]: search("search_official_votes", "Find individually documented official votes in public minutes", "Votes", [query("meetingId", 240), query("official", 100)]),
      [paths.campaigns]: search("search_campaigns", "Look up campaign finance records and selected disclosed donors", "Campaigns", [query("candidateId", 100)]),
      [paths.compare]: { get: {
        operationId: "compare_candidates", summary: "Compare reporting periods and amounts for two to four sourced candidate records",
        parameters: [{ name: "ids", in: "query", required: true, style: "form", explode: false,
          description: "Comma-separated candidateId values from search_campaigns, in the desired order.",
          schema: { type: "array", minItems: 2, maxItems: 4, uniqueItems: true, items: { ...text, maxLength: 100 } } }],
        responses: { 200: response("Comparable metrics and limits", "Comparison"), 400: response("Invalid IDs", "Error"), 404: response("Report missing", "Error") },
      } },
      [paths.records + "/{id}"]: {
        get: {
          operationId: "get_record", summary: "Read dated events, citations and caveats. Amounts are in US cents.",
          parameters: [{ name: "id", in: "path", required: true, schema: id }],
          responses: { 200: response("Reviewed evidence", "Record"), 404: response("Unknown timeline", "Error") },
        },
      },
    },
    components: { schemas: {
      Error: object({ error: text }),
      Guide: object({
        name: text, url, description: text, scope: text, guidance: list(text), freshness: text,
        sections: list(object({ title: text, url, purpose: text })),
        coverage: list(object({ id: text, name: text, communityId: text, count, url })),
        campaigns: list(object({ id: text, name: text, count })),
        meetings: object({ agendas: count, votes: count, note: text, jurisdictions: list(object({ name: text, agendas: count, votes: count })) }),
        release: { anyOf: [{ type: "null" }, object({ id: text, createdAt: { ...text, format: "date-time" }, coverageComplete: { type: "boolean" } })] },
        research: object({ documentation: url, openapi: url, mcp: url }),
      }),
      Agenda: object({ ...meeting, title: text, status: text, agendaUrl: url, items: list(object(item)), itemCount: count, itemsTruncated: bool }),
      OfficialVote: object({ ...vote, recordingUrl: url }, Object.keys(vote)),
      Campaign: object({ ...report, filedOn: nullableText, amended: bool, refundIncludedCents: amount }, Object.keys(report)),
      Agendas: results("Agenda"),
      Votes: results("OfficialVote"),
      Campaigns: results("Campaign"),
      Comparison: object({
        candidates: list(ref("Campaign")), comparable: bool, note: text,
        metrics: list(object({ field: text, valuesCents: list(amount) })),
      }),
      Results: object({ records: list(ref("Summary")), scope: text, note: text }),
      Summary: object({ id, jurisdiction: text, jurisdictionName: text, title: text, company: text, reference: text, summary: text, eventCount: count, gaps: list(text), url }),
      Record: { allOf: [ref("Summary"), object({ events: list(ref("Event")), truncated: { type: "boolean" }, note: text })] },
      Event: object({
        kind: { enum: ["contribution", "vote", "contract", "invoice", "payment"] },
        day: { type: ["string", "null"], format: "date" },
        status: { enum: ["documented", "possible", "conflict", "pending"] },
        label: text, description: text, reference: text, recipient: text,
        cents: { type: "integer", description: "US cents. Missing amounts are unknown." },
        sources: list(object({ url, label: text })),
      }, ["kind", "day", "status", "label", "description", "sources"]),
    } },
  });
}
