import figures from "../statements/figure-reviews.json";
import { commitments, governor } from "./commitments";
import { recordOfficials } from "./records";
import { statementId, type CivicStatement } from "../statements/subject";
import type { OfficeIdentity } from "../officials/office-identity";

type Kind = "candidate" | "official";
export type HistoryPerson = {
  id: string; name: string; role:string; kind:Kind; office?:OfficeIdentity;
  aliases:string[]; other?:string;
};

// Primary/general campaign IDs can point at one set of statements. Only a
// reviewed same-person, same-office mapping can transfer a governing record.
const campaigns = figures.candidates;
const local = recordOfficials.map((p): HistoryPerson => ({
  id:p.id, kind:"official", name:p.name, role:p.officeTitle + " · " + p.jurisdictionName,
  office:p, aliases:[p.aliasId],
}));
const shared = campaigns.find(p => p.applyToOfficial && p.officialId === governor.id && p.officialName === governor.name &&
  p.officialOffice === governor.officeTitle && p.office === "Governor");
export const directory: HistoryPerson[] = [
  ...local,
  { id:governor.id, kind:"official", name:governor.name, role:governor.officeTitle, office:governor,
    aliases:[], other:shared?.ids[0] },
  ...campaigns.filter(p => p !== shared).map((p): HistoryPerson => ({
    id:p.ids[0], name:p.name, role:["Nevada", p.office, "candidate", p.year].join(" "), kind:"candidate",
    aliases:p.ids.slice(1),
  })),
];

export function historyPerson(kind: Kind, id: string) {
  if (kind === "candidate" && shared?.ids.includes(id)) return directory.find(p => p.id === governor.id);
  return directory.find(p => p.kind === kind && (p.id === id || p.aliases.includes(id)));
}
export function historyUrl(person: HistoryPerson) {
  return "/credibility?person=" + encodeURIComponent(person.id);
}
export function profileUrl(person: HistoryPerson) {
  return "/" + person.kind + "s/" + encodeURIComponent(person.id);
}
export function verifiedPromise(s: CivicStatement, reviewed = commitments) {
  if (s.kind !== "announcement" || !s.date || !s.authorId || s.form !== "original") return;
  const digest = statementId(s);
  const matches = reviewed.filter(c => c.memberStatementId === digest && s.date!.slice(0,10) <= c.through);
  if (matches.length === 1) return matches[0];
}
export const tracked = (id: string) => commitments.filter(p => p.official.id === id);
export function statementHistory(kind: string, id?: string) {
  if (!id) return;
  if (kind !== "official" && kind !== "candidate") return "/citizens/" + encodeURIComponent(id) + "?work=statements#work";
  const person = historyPerson(kind, id);
  if (person) return historyUrl(person);
}
