import { createHash } from "node:crypto";
import { meetingIndex } from "../ai/meetings";
import { civicEventDay } from "../events/lifecycle";
import { records } from "../financials/nevada-records";
import { board, boardActions } from "../officials/carson-board";
import type { OfficeIdentity } from "../officials/office-identity";
import { byId, recordOfficial, recordOfficials } from "./roster";
export { recordOfficial, recordOfficials } from "./roster";

export type OfficeRecord = {
  id: string; date: string; item: string; title: string;
  vote: "Yes" | "No" | "Abstained" | null; role: "Moved" | "Seconded" | null;
  tally: string | null; source: string; agendaUrl: string | null; page: number | null;
};

type Index = ReturnType<typeof meetingIndex>;
const carson = "Carson City";
const washoe = "Washoe County";
const countyBoard = "Board of County Commissioners";
const cityBoard = "Board of Supervisors";

type Add = (id: string, record: OfficeRecord) => void;

// Check the archive against this release's approved public roll calls. This
// removes stale votes when a joint board posts replacement or disputed minutes.
function carsonRecords(index: Index, add: Add) {
  const released = new Set(index.votes.filter(v => v.jurisdiction === "Carson City, NV" && v.body === cityBoard && v.tally)
    .map(v => JSON.stringify([v.official, v.date, v.sourceUrl, v.item, v.title, v.vote])));
  for (const member of board) {
    for (const row of boardActions(member)) {
      if (!released.has(JSON.stringify([member.name, row.date, row.source, row.item, row.title, row.choice]))) continue;
      const { id, choice, role, ...motion } = row;
      add(member.id, { ...motion, id: "carson-" + id, vote: choice, role: role === "Moved" || role === "Seconded" ? role : null });
    }
  }
}

// Only these 2026 minutes use surname expansion, scoped to this board and
// these documents. Motion and second are recorded separately from the vote.
function countyRecords(index: Index, add: Add) {
  function officer(label: string) {
    const surname = /^(?:Commissioner|(?:Vice[- ]?)?Chair) ([A-Za-z'-]+)$/.exec(label)?.[1];
    const matches = recordOfficials.filter(c => c.jurisdictionName === washoe && c.name.split(" ").at(-1) === surname);
    return matches.length === 1 ? matches[0] : null;
  }
  function record(row: OfficeRecord, mover: string, second: string) {
    const first = officer(mover), other = officer(second);
    if (!first || !other || first === other || !row.date.startsWith("2026-") || !row.item ||
        !/^https:\/\/washoe-nv\.legistar\.com\/View\.ashx\?M=M&ID=\d+&GUID=[A-F0-9-]{36}$/i.test(row.source) ||
        !index.archiveMatches("Washoe County, NV", countyBoard, row.date, row.agendaUrl, row.source)) return;
    add(first.id, { ...row, role: "Moved" });
    add(other.id, { ...row, role: "Seconded" });
    for (const vote of index.votes) {
      if (vote.vote !== "No" || !vote.tally || vote.sourceUrl !== row.source || vote.item !== row.item ||
          vote.date !== row.date || vote.title !== row.title || vote.body !== countyBoard || vote.jurisdiction !== "Washoe County, NV") continue;
      const person = officer("Commissioner " + vote.official);
      if (person) add(person.id, { ...row, vote: "No" });
    }
  }
  for (const v of records.votes) {
    if (v.minutesStatus !== "Published" || !/^\d+-\d+$/.test(v.minutesTally) || v.block ||
        v.agenda !== v.minutes.replace("?M=M&", "?M=A&") || v.result !== "Passed") continue;
    const tally = v.minutesTally.replace("-", "–");
    if (v.tally !== tally && !(v.tally === "Unanimous" && tally.endsWith("–0")) && v.tally !== "Count unavailable") continue;
    record({ id: "washoe-" + v.event + "-" + v.item, item: v.item, title: v.subject, date: v.day,
      source: v.minutes, agendaUrl: v.agenda, tally: "Approved " + tally, page: null, role: null, vote: null }, v.mover, v.seconder);
  }
  for (const trail of records.trails) {
    for (const a of trail.actions) {
      if (!/^\d+-\d+$/.test(a.tally)) continue;
      record({ id: "washoe-" + a.ref, item: a.item, title: a.title, date: a.day,
        source: a.minutes, agendaUrl: null, tally: "Approved " + a.tally.replace("-", "–"),
        page: null, role: null, vote: null }, a.mover, a.seconder);
    }
  }
}

function releasedRecords(index: Index, add: Add) {
  // Batch by the specific motion. An approved identity, a current scoped
  // minutes link and an exact public name are required for newly parsed rows.
  const groups = new Map<string, Map<string, OfficeRecord>>();
  const conflicts = new Set<string>();
  for (const [row, officialId] of index.attributions) {
    const person = byId(officialId);
    if (!person || !row.item || !row.title || row.jurisdiction !== person.jurisdictionName + ", NV" ||
        row.body !== (person.jurisdictionName === carson ? cityBoard : countyBoard) ||
        !recordOfficial({ ...person, name: row.official })) continue;
    const key = [row.jurisdiction, row.body, row.date, row.sourceUrl, row.item];
    const id = "minutes-" + createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 24);
    const group = groups.get(id) ?? new Map<string, OfficeRecord>();
    const prior = group.get(person.id);
    if ([...group].some(([who, entry]) => entry.title !== row.title || (row.role && who !== person.id && row.role === entry.role)) ||
        (prior?.vote && row.vote && prior.vote !== row.vote) || (prior?.role && row.role && prior.role !== row.role)) {
      conflicts.add(id);
    }
    group.set(person.id, { id, item: row.item, title: row.title, date: row.date, source: row.sourceUrl,
      agendaUrl: row.agendaUrl, page: prior?.vote ? prior.page : row.page, tally: null,
      vote: row.vote ?? prior?.vote ?? null, role: row.role ?? prior?.role ?? null });
    groups.set(id, group);
  }
  for (const [id, group] of groups) {
    if (!conflicts.has(id)) for (const [person, entry] of group) add(person, entry);
  }
}

export function projectOfficeRecords(index: Index, through: string) {
  const people = new Map<string, OfficeRecord[]>();
  const archive = new Set<string>();
  const add: Add = (id, row) => {
    if (row.date > through || civicEventDay(row.date) !== row.date) return;
    const key = JSON.stringify([row.source.split("#")[0], row.item]);
    if (row.id.startsWith("minutes-")) {
      if (archive.has(key)) return;
    } else archive.add(key);
    const rows = people.get(id) ?? [];
    rows.push(row);
    people.set(id, rows);
  };
  carsonRecords(index, add);
  countyRecords(index, add);
  releasedRecords(index, add);
  const order = new Intl.Collator("en", { numeric: true });
  for (const rows of people.values()) rows.sort((a, b) => b.date.localeCompare(a.date) || order.compare(b.id, a.id));
  return people;
}

// Reuse the same public projection across profiles and routes. A new release
// replaces the index when any input changes. Re-evaluate future dates daily.
let cache: { index: Index; day: string; people: Map<string, OfficeRecord[]> } | undefined;
export function officeRecords(official: OfficeIdentity): OfficeRecord[] {
  const person = recordOfficial(official);
  if (!person) return [];
  const index = meetingIndex();
  const day = civicEventDay(new Date())!;
  if (!cache || cache.index !== index || cache.day !== day) cache = { index, day, people: projectOfficeRecords(index, day) };
  return cache.people.get(person.id)?.slice() ?? [];
}
