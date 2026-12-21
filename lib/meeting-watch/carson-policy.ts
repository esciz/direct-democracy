import type {WatchMeeting} from "./types";

export const publisher = "https://carsoncity.granicus.com/ViewPublisher.php?view_id=2";
export const cityCalendar = "https://www.carsoncity.gov/government/city-meetings/calendar";
export const districtCalendar = "https://www.carsoncityschools.com/our-district/school-board";
export const schoolFeed = "https://www.carsoncityschools.com/fs/calendar-manager/events.ics?feed_id=7ac26c45-5663-42dd-b3be-9a10b7380237";
export const schoolBoard = "Carson City School District Board of Trustees";
export const cityBodies = [
  "Board of Supervisors", "Board of Supervisors and Board of Health",
  "Board of Supervisors and Redevelopment Authority", "Planning Commission",
];
// Only the matching public calendar occurrences are eligible for these
// additional boards. Never attach a Supervisors document to a committee.
export const nativeBodies = [...cityBodies,
  "Carson City Culture & Tourism Authority", "9-1-1 Surcharge Advisory Committee", "Parks and Recreation Commission",
];
const cityEvent = /^https:\/\/www\.carsoncity\.gov\/Home\/Components\/Calendar\/Event\/([1-9]\d{0,11})\/\d{1,12}$/i;
const agenda = /^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&(event|clip)_id=([1-9]\d{0,11})$/;

export function validCarsonSource(url:string) {
  return [publisher, cityCalendar, districtCalendar, schoolFeed, "https://notice.nv.gov/"].includes(url) ||
    /^https:\/\/www\.carsoncity\.gov\/government\/city-meetings\/calendar\/-curm-(?:0?[1-9]|1[012])\/-cury-20\d\d$/.test(url);
}

export function granicusKey(url:string) {
  const match = url.match(agenda);
  return match ? "carson-granicus-" + match[1] + "-" + match[2] : undefined;
}

// Only the public viewer may be linked. A redirect to the document store
// belongs to a single fetch and is never a public source in the watch feed.
export function validCarson(m:WatchMeeting):boolean {
  if (m.label !== undefined || m.commentClose !== undefined || m.items.some(i=>i.href !== undefined)) return false;
  if (m.items.length && (!m.agendaUrl || m.status === "cancelled")) return false;
  if (m.body === schoolBoard) {
    return (m.url === districtCalendar || m.url === publisher) && m.id === "carson-school-" + m.day && m.agendaUrl === undefined;
  }
  const city = m.url.match(cityEvent);
  if (city) return nativeBodies.includes(m.body) && m.id === "carson-calendar-" + city[1] && m.agendaUrl === undefined;
  return cityBodies.includes(m.body) && m.url === publisher && /^carson-granicus-(?:event|clip)-[1-9]\d{0,11}$/.test(m.id) &&
    (m.agendaUrl === undefined || m.id === granicusKey(m.agendaUrl));
}
