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

export const dynamic = "force-static";
export function GET() {
  return publicJson({
    openapi: "3.1.0",
    info: { title: "Direct Democracy public research", version: "1.0.0", description: scope },
    servers: [{ url: site }],
    paths: {
      [paths.siteGuide]: {
        get: {
          operationId: "get_site_guide", summary: "Find site sections, coverage, jurisdiction IDs and evidence limits",
          responses: { 200: response("Current public coverage", "Guide") },
        },
      },
      [paths.records]: {
        get: {
          operationId: "search_records", summary: "Find reviewed public timelines by name or reference",
          parameters: [
            { name: "query", in: "query", schema: { ...text, maxLength: 100 }, example: "Lumos" },
            { name: "jurisdiction", in: "query", schema: { ...text, maxLength: 80 }, example: "carson" },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } },
          ],
          responses: { 200: response("Matching timelines", "Results"), 400: response("Invalid filters", "Error") },
        },
      },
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
        release: { anyOf: [{ type: "null" }, object({ id: text, createdAt: { ...text, format: "date-time" }, coverageComplete: { type: "boolean" } })] },
        research: object({ documentation: url, openapi: url, mcp: url }),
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
