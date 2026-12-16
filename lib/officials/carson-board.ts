import { civicEventDay, eventMinutesLinks } from "../events/lifecycle";
import type { CivicEvent } from "../events/types";
import { sameOfficeholder, type OfficeIdentity } from "./office-identity";
import archive from "./carson-roll-calls.json";

// A dated roster, scoped to this board and these minutes. A successor in the
// same ward must never inherit the prior officeholder's votes or filings.
export const boardSources = {
  checked: "2026-12-15",
  roster: "https://www.carsoncity.gov/government/departments-a-f/clerk-recorder/elections-department/carson-city-elected-officials",
  results2024: "https://www.carsoncity.gov/home/showpublisheddocument/90421/638676020050300000#page=3",
  results: "https://ballotpedia.org/City_elections_in_Carson_City,_Nevada_(2026)",
  archive: "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2",
};

export const board = [
  { name: "Lori Bagwell", office: "Mayor", id: "current-official-818378e0f1978802", elected: 2024 },
  { name: "Stacey Giomi", office: "Supervisor, Ward 1", id: "current-official-8a5826ceff1ae533", elected: 2026 },
  { name: "Maurice White", office: "Supervisor, Ward 2", id: "current-official-ff8eceeefa9a4051", elected: 2024 },
  { name: "Curtis Horton", office: "Supervisor, Ward 3", id: "current-official-3f97e1952c9a884e", elected: 2026 },
  { name: "Lisa Schuette", office: "Supervisor, Ward 4", id: "current-official-0fba08250daa4442", elected: 2024 },
].map(person => ({ ...person, surname: person.name.split(" ")[1] }));

type Member = (typeof board)[number];
type Meeting = (typeof archive)[number];
type Motion = Meeting["calls"][number];
const choices = { ayes: "Yes", nays: "No", abstentions: "Abstained", absent: "Absent" } as const;
const categories = Object.keys(choices) as (keyof typeof choices)[];

function names(value: string) {
  if (value === "None") return [];
  return value.replace(/\b(?:Supervisors?|Mayor) /g, "").split(/, (?:and )?| and /);
}

// Every roster member must be named exactly once. No inferred votes from
// attendance, a motion, a second, a consent agenda, or a unanimous total.
export function parseBoardMotion(call: Motion) {
  const counts = /^APPROVED \((\d+)-(\d+)-(\d+)\)$/.exec(call.result);
  if (!counts) return null;
  if (categories.some(key => typeof call[key] !== "string")) return null;
  const groups = categories.map(key => names(call[key]));
  if (groups.slice(0, 3).some((group, i) => group.length !== Number(counts[i + 1]))) return null;
  const participants = groups.flat();
  if (participants.length !== board.length || new Set(participants).size !== board.length ||
      !board.every(member => participants.includes(member.surname))) return null;
  const officer = (value: string) => board.find(member =>
    value === (member.office === "Mayor" ? "Mayor " : "Supervisor ") + member.surname);
  const mover = officer(call.mover);
  const seconder = officer(call.seconder);
  if (!mover || !seconder || mover === seconder ||
      groups[3].includes(mover.surname) || groups[3].includes(seconder.surname)) return null;
  const votes = board.map(member => ({
    member,
    choice: choices[categories[groups.findIndex(group => group.includes(member.surname))]],
    role: member === mover ? "Moved" : member === seconder ? "Seconded" : null,
  }));
  const [yes, no, abstain] = groups.map(group => group.length);
  const tally = "Approved " + yes + "–" + no + (abstain ? " · " + abstain + " abstained" : "") +
    (groups[3].length ? " · " + groups[3].length + " absent" : "");
  return { votes, tally };
}

const reviewedMeetings = archive.flatMap(meeting => {
  const match = /^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=(\d+)&doc_id=[a-f0-9-]{36}$/.exec(meeting.minutesUrl);
  if (!match || !/^2026-\d\d-\d\d$/.test(meeting.date) || !civicEventDay(meeting.date) ||
      !/^[a-f0-9]{64}$/.test(meeting.sha256)) return [];
  const agendaUrl = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=" + match[1];
  const calls = meeting.calls.flatMap(call => {
    const parsed = parseBoardMotion(call);
    if (!parsed || !Number.isInteger(call.page) || call.page < 1 || call.page > meeting.pages ||
        meeting.calls.filter(row => row.ordinal === call.ordinal).length !== 1) return [];
    return [{
      ...parsed, item: call.item, page: call.page, title: call.title,
      id: match[1] + "-" + call.ordinal, source: meeting.minutesUrl + "#page=" + call.page,
    }];
  });
  return [{ date: meeting.date, agendaUrl, minutesUrl: meeting.minutesUrl, calls }];
});

export function boardMember(official: OfficeIdentity) {
  return board.find(member => sameOfficeholder(official, member.name, member.office, "Carson City") &&
    (official.id === member.id || !official.id.startsWith("current-official-")));
}

export function boardActions(member: Member) {
  return reviewedMeetings.flatMap(meeting => meeting.calls.flatMap(call => {
    const vote = call.votes.find(row => row.member.id === member.id);
    if (!vote || vote.choice === "Absent") return [];
    const { votes: _others, ...motion } = call;
    return [{ ...motion, date: meeting.date, agendaUrl: meeting.agendaUrl, choice: vote.choice, role: vote.role }];
  }));
}

export type BoardAction = ReturnType<typeof boardActions>[number];

export function meetingRollCalls(event: Pick<CivicEvent, "meetingRecordId" | "startsAt" | "minutesUrl" | "minutesDocuments" | "agendaUrl">) {
  if (!event.startsAt || !/^meeting-carson-city-board-of-supervisors-(?:name-)?board-of-supervisors-/.test(event.meetingRecordId ?? "")) return [];
  const day = civicEventDay(event.startsAt);
  const meeting = reviewedMeetings.find(row => row.date === day);
  if (!meeting) return [];
  // Avoid crossing into a companion board's minutes, or attaching an old
  // extraction to a replacement document.
  const minutes = eventMinutesLinks(event).filter(link => link.href);
  if (minutes.length ? !minutes.some(link => link.href === meeting.minutesUrl) : event.agendaUrl !== meeting.agendaUrl) return [];
  return meeting.calls;
}

export function formatRecordDate(day: string) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
