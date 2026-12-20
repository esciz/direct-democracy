import { board } from "../officials/carson-board";
import { sameOfficeholder, type OfficeIdentity } from "../officials/office-identity";

type Official = OfficeIdentity & { aliasId: string };
const carson = "Carson City";
const washoe = "Washoe County";

// Explicit person/office pairs for the reviewed rosters. The directory and
// imported profiles use different IDs. Never join a successor by seat alone.
const aliases: Record<string, string> = {
  "current-official-818378e0f1978802": "cmpzxd6as00gdln07jynkyiwo",
  "current-official-8a5826ceff1ae533": "cmpzxd6co00gfln07xnxcdyhb",
  "current-official-ff8eceeefa9a4051": "cmpzxd6el00ghln07lggje3x2",
  "current-official-3f97e1952c9a884e": "cmpzxd6fl00gjln07it9f65g3",
  "current-official-0fba08250daa4442": "cmpzxd6gm00glln07c36i0szd",
};
const commissioners = [
  ["current-official-41f8d7bea1b0e44a", "cmpzxdzrl00hvln896vijbavf", "Alexis Hill", "District 1, Commissioner"],
  ["current-official-82e8c46ba49b8f09", "cmpzxdzsk00hxln89p5cajnpz", "Michael Clark", "District 2, Commissioner"],
  ["current-official-477b8b3d77dcdeb3", "cmpzxdzqn00htln896hqxcvp9", "Mariluz Garcia", "District 3, Vice Chair"],
  ["current-official-ed42e9eca44e1a3b", "cmpzxdzot00hrln89kjcxp1ki", "Clara Andriola", "District 4, Chair"],
  ["current-official-7469a97dc82823e5", "cmpzxdzth00hzln89w7l03c63", "Jeanne Herman", "District 5, Commissioner"],
].map(([id, aliasId, name, officeTitle]) => ({ id, aliasId, name, officeTitle, jurisdictionName: washoe }));

export const recordOfficials: Official[] = [
  ...board.map(({ id, name, office }) => ({ id, aliasId: aliases[id], name, officeTitle: office, jurisdictionName: carson })),
  ...commissioners,
];

export function byId(id: string) {
  if (!id) return undefined;
  return recordOfficials.find(person => person.id === id || person.aliasId === id);
}
export function recordOfficial(official: OfficeIdentity) {
  const person = byId(official.id);
  if (!person) return undefined;
  const seat = person.officeTitle.replace(/, (?:Vice )?Chair$/, ", Commissioner");
  return [person.officeTitle, seat].some(title => sameOfficeholder(official, person.name, title, person.jurisdictionName))
    ? person : undefined;
}
