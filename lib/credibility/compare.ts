import { createHash } from "node:crypto";
import type { OfficeRecord } from "./records";
import type { OfficeIdentity } from "../officials/office-identity";

export const states = {
  met: "Promised step taken",
  action: "Supporting action",
  mixed: "Mixed actions",
  opposed: "Opposing action",
  context: "Related records",
  open: "Awaiting evidence",
  review: "Needs review",
};
export type Status = keyof typeof states;
type Direction = "supports" | "opposes" | "context" | "delivered";
type ReviewedVote = { id: string; fingerprint: string; direction: Exclude<Direction,"delivered"> };
export type Evidence = {
  date: string; title: string; source: string; detail: string;
  kind: "Roll call" | "Outcome" | "Proposal" | "Veto" | "Law" | "Implementation" | "Motion";
  direction: Direction;
};
export type Commitment = {
  id: string; official: OfficeIdentity; title: string; date: string; source: string; publisher: string;
  text: string; type: "Promise" | "Priority"; period: string; from: string; through: string;
  // Optional exact public announcement revision, reviewed against a separate
  // public campaign source and official roster. Never join on display name.
  memberStatementId?: string;
  votes: ReviewedVote[]; events?: Evidence[]; topics?: RegExp[]; interpretation: string;
};
export type Event = Evidence & { record?: OfficeRecord; automatic?: boolean };

export function recordDigest(official: OfficeIdentity, r: OfficeRecord) {
  return createHash("sha256").update(JSON.stringify([official.id, official.name, official.officeTitle, official.jurisdictionName,
    r.id, r.date, r.item, r.title, r.vote, r.role, r.tally, r.source, r.page])).digest("hex");
}
const validDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;

export function asEvent(record: OfficeRecord): Event {
  return {
    title: record.title, record, date: record.date, source: record.source, direction: "context",
    kind: record.vote ? "Roll call" : "Motion",
    detail: ["Item " + record.item, record.page && "p. " + record.page, record.tally].filter(Boolean).join(" · "),
  };
}

// The seat and date window belong to the reviewed claim. An automatically
// related title can add evidence, but can never assign a direction or outcome.
export function compare(c: Commitment, official: OfficeIdentity | undefined, rows: readonly OfficeRecord[], today: string) {
  const same = official && (["id","name","officeTitle","jurisdictionName"] as const).every(k => official[k] === c.official[k]);
  const valid = same && [today,c.from,c.through,c.date].every(validDay) && c.from <= c.through && c.date <= today;
  const during = (date: string) => valid && validDay(date) && date > c.date && date >= c.from && date <= c.through && date <= today;
  const events: Event[] = [];
  let held = !valid;
  for (const event of c.events ?? []) {
    if (during(event.date) && event.source.startsWith("https://")) events.push(event);
    else held = true;
  }
  const pinned = new Set(c.votes.map(r => r.id));
  if (pinned.size !== c.votes.length) held = true;
  const index = new Map<string, OfficeRecord | null>();
  for (const row of rows) index.set(row.id, index.has(row.id) ? null : row);
  for (const vote of c.votes) {
    const row = index.get(vote.id);
    if (!row || !during(row.date) || !row.source.startsWith("https://") || recordDigest(c.official, row) !== vote.fingerprint ||
        (vote.direction !== "context" && row.vote !== "Yes" && row.vote !== "No")) {
      held = true;
      continue;
    }
    events.push({ ...asEvent(row), direction: vote.direction });
  }
  for (const row of index.values()) {
    if (!row || pinned.has(row.id) || !during(row.date) || !row.source.startsWith("https://") ||
        !c.topics?.some(f => f.test(row.title))) continue;
    events.push({ ...asEvent(row), automatic: true });
  }
  events.sort((a,b) => a.date.localeCompare(b.date) || (a.record?.item ?? "").localeCompare(b.record?.item ?? "", "en", { numeric:true }));
  const has = (d: Direction) => events.some(e => e.direction === d);
  const supporting = has("supports") || has("delivered");
  const status: Status = held ? "review" : has("opposes") ? supporting ? "mixed" : "opposed" :
    has("delivered") && c.type === "Promise" ? "met" : supporting ? "action" : events.length ? "context" : "open";
  return {
    claim: c, events, status, last: events.at(-1)?.date ?? c.date,
    note: held ? "Part of the reviewed record has changed or is unavailable. The comparison is on hold until the sources can be checked." :
      c.interpretation,
  };
}
export type Comparison = ReturnType<typeof compare>;
