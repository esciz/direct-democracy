import { createHash } from "node:crypto";
import published from "./brief-wording.json";
import type { PublicMeetingItemRecord } from "./types";

export type Wording = { category: string; headline: string; explanation: string };
type Kind = PublicMeetingItemRecord["source_document_type"];

// The district packet and city copy can contain the exact same agenda text.
// The wording describes only this excerpt. Never carry it over to the minutes.
export function wordingKey(passage: string, number: string | null, kind: Kind) {
  const key = [kind === "board_packet" ? "agenda" : kind, number?.toLowerCase(), passage];
  return createHash("sha256").update(JSON.stringify(key)).digest("hex");
}

const byExcerpt: Record<string, Wording> = published;
export function publishedWording(passage: string, number: string | null, kind: Kind) {
  return kind ? byExcerpt[wordingKey(passage, number, kind)] : undefined;
}

// A generated draft can explain the subject, never certify an outcome. Votes
// and costs keep their own evidence requirements even after editorial review.
export function validateWording(row: unknown, passage: string): Wording {
  if (!row || typeof row !== "object") throw new Error("Missing wording");
  const { category, headline, explanation } = row as Wording;
  for (const [value, limit] of [[category, 32], [headline, 78], [explanation, 190]] as const) {
    if (typeof value !== "string" || !value.trim() || value.trim() !== value || value.length > limit ||
      /[@<>{}\n…]|https?:|\.\.\.|\b(?:motion carried|passed|voted|approved|denied|enacted|unanimous(?:ly)?|rejected|adopted)\b/i.test(value)) {
      throw new Error("Invalid topic, length, or decision language");
    }
    const numbers = (s: string) => s.match(/\$?\d+(?:[,.]\d+)*%?/g) ?? [];
    const allowed = new Set(numbers(passage));
    if (numbers(value).some(n => !allowed.has(n))) throw new Error("Unsupported number in topic");
  }
  return { category, headline, explanation };
}

// When exact wording isn't available, labels use the subject of this item.
// Narrow matches precede broad terms such as "school", "contract" or "tax".
const subjects: [RegExp, string, string][] = [
  [/\b(?:early (?:notice|notification)|resign|retire)\b.*\b(?:incentive|staff|resign|retire)\b/i, "Staffing", "Notice of resignation or retirement"],
  [/\bstudents? to work during school/i, "Student jobs", "Work shifts during school hours"],
  [/\bschool assignment|assignment within district/i, "School enrollment", "Which school a student attends"],
  [/\bschool counseling|student support|homebound/i, "Student support", "School services for students"],
  [/\b(?:new courses|curriculum|technical education|instructional materials)\b/i, "Curriculum", "What students learn in school"],
  [/\b(?:school|student|teacher|classroom)s?\b.*\b(?:funding|bond|budget|financ)/i, "School funding", "How schools are funded"],
  [/\b(?:voter registration|election management)\b/i, "Elections", "Managing voter records and elections"],
  [/\b(?:elections?|ballots?|polling places?)\b/i, "Voting", "Local election plans"],
  [/\b(?:waterline|water main|water supply|water transmission|drinking water)\b/i, "Utilities", "Local water service"],
  [/\b(?:sewer|wastewater|stormwater|drainage)\b/i, "Utilities", "Sewers and drainage"],
  [/\b(?:affordable housing|homeless\w*)\b/i, "Housing", "Housing assistance"],
  [/\b(?:housing|residential|single.family|subdivision)\b/i, "Housing", "Housing and development"],
  [/\b(?:rezon\w*|zoning|land use|special use permit)\b/i, "Land use", "How local land can be used"],
  [/\b(?:road closures?|street closures?|closure of .{1,50}street)\b/i, "Travel", "Proposed street closures"],
  [/\b(?:traffic|parking|pedestrian|sidewalks?|crosswalks?)\b/i, "Transportation", "Traffic and street access"],
  [/\b(?:bus routes?|transit|transportation)\b/i, "Transportation", "Getting around the community"],
  [/\b(?:fire department|firefighters?|ambulances?|emergency medical)\b/i, "Public safety", "Fire and emergency services"],
  [/\b(?:police|sheriff|law enforcement)\b/i, "Public safety", "Local law enforcement"],
  [/\b(?:parks?|recreation|open space)\b/i, "Parks & recreation", "Local parks and recreation"],
  [/\b(?:appoint\w*|reappoint\w*)\b/i, "Appointments", "Who will serve in a public role"],
  [/\b(?:collective bargaining|labor agreement|employee benefits|salaries)\b/i, "Employment", "Pay and benefits for public employees"],
  [/\b(?:schools?|students?|teachers?|ccsd|superintendent)\b/i, "Education", "Local schools"],
  [/\b(?:property tax|assessor|tax roll)\b/i, "Taxes", "Property tax assessments"],
  [/\b(?:tax|taxes|taxation)\b/i, "Taxes", "Local taxes"],
  [/\b(?:rates?|fees?)\b/i, "Fees", "Charges for local services"],
  [/\b(?:settlement|bodily injury claim)\b/i, "Legal claims", "Resolving a legal claim"],
  [/\b(?:licenses?|licensing)\b/i, "Licensing", "Permission to operate"],
  [/\b(?:grants?|donations?)\b/i, "Funding", "Grants and donations"],
  [/\b(?:budget|bonds?|appropriations?|treasury)\b/i, "Public money", "Government funding and spending"],
  [/\b(?:contract|bids?|purchase|procurement|buy)\b/i, "Public spending", "Government purchases and contracts"],
  [/\b(?:ordinance|resolution|regulation|policy)\b/i, "Local policy", "Rules and policies"],
];

export function topicLabels(subject: string, area?: PublicMeetingItemRecord["policy_area"]) {
  const match = subjects.find(([test]) => test.test(subject));
  const label = area && area !== "Other" ? area : "Public business";
  return { category: match?.[1] ?? label, headline: match?.[2] ?? label };
}
