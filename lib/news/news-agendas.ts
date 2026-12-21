import { meetingIndex } from "../ai/meetings";
import { getCommunityById } from "../community/communities";
import { civicEventDay } from "../events/lifecycle";
import type { NewsEvidence, NewsSubject } from "./evidence";
import { carsonCenter } from "./featured";

type Calendar = ReturnType<typeof meetingIndex>["calendar"];
const localName = (s: string) => s.replace(/, (?:NV|Nevada)$/i, "").replace(/^Carson City County$/i, "Carson City");
const words = (s: string) => " " + s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
function docket(text: string, jurisdiction: string): string[] {
  const lower = text.toLowerCase();
  const planning = lower.match(/\b[a-z]{2,7}-20\d{2}-\d{3,6}\b(?!-\w)/g) ?? [];
  // Washoe's adopted format includes e.g. WMPA26-0003, WRZA26-0004
  // and H26-0003VARI. Numeric suffixes alone are ambiguous across boards.
  const county = jurisdiction === "Washoe County"
    ? lower.match(/\b(?:w[a-z]{2,6}\d{2}-\d{4}|h\d{2}-\d{4}vari)\b(?!-\w)/g) ?? [] : [];
  // Preserve the reference type and leading zeros. A numbered ordinance
  // cannot establish the identity of a similarly numbered contract.
  const numbered = lower.matchAll(/\b(contract|resolution|ordinance)\s*(?:no\.?|number|#)?\s*(\d{7,12}|\d{4}-\d{2,6})\b(?!-\w)/g);
  return [...planning, ...county, ...Array.from(numbered, ([, kind, id]) => kind + "-" + id)];
}

const action = /\b(?:possible action|public hearing|consider(?:ation)?|vote on|request for approval|approve|authorize|adopt)\b/i;
const excluded = /\b(?:minutes|public comment(?:s)?|closed session|informational|non[- ]action|no action|discussion only|cancell?ed|withdrawn|postponed|removed from|tabled)\b/i;

// A matching street, issue, category or reporter's mention of a public body
// is insufficient. Require a docket number or a specific named development.
function subjectTest(story: NewsSubject, jurisdiction: string) {
  if (story.sourceUrl === carsonCenter.sourceUrl || /\bebay\b/i.test(story.title)) {
    // The preliminary review naming a different applicant does not tie a
    // later item to eBay. Require both facts in the same agenda item.
    if (jurisdiction !== "Carson City" || !/\bebay\b/i.test(story.title) ||
        !/\bdata[ -]?cent(?:er|re)\b/i.test(story.title)) return null;
    return (title: string) => /\bebay\b/i.test(title) && /\bdata[ -]?cent(?:er|re)\b/i.test(title);
  }
  const ids = [...docket(story.title, jurisdiction), ...docket(story.excerpt ?? "", jurisdiction)];
  if (ids.length) return (title: string) => docket(title, jurisdiction).some(id => ids.includes(id));
  const projects = story.title.matchAll(
    /\b([A-Za-z]{4,}[ -][A-Za-z]{3,}) (?:apartments|subdivision|townhomes|industrial park|solar farm|shopping center|business park|data center)\b/gi,
  );
  const names = Array.from(projects).flatMap(([project, name]) => {
    if (!/^[A-Z][A-Za-z]{3,}[ -][A-Z][A-Za-z]{2,}$/.test(name) || words(name).includes(words(jurisdiction)) ||
        /\b(?:proposed|plans|largest|affordable|new|local|city|county|east|west|north|south|nevada|carson|washoe|reno|sparks|housing|public)\b/i.test(name)) return [];
    return [words(project)];
  });
  return names.length ? (title: string) => names.some(name => words(title).includes(name)) : null;
}

// Supply only meetingIndex().calendar, which already enforces the registered
// body, approved hosts, public visibility and the item's exact agenda source.
export function matchNewsAgendas(items: NewsSubject[], calendar: Calendar, now: number) {
  const results = new Map<string, NewsEvidence[]>();
  const today = civicEventDay(new Date(now));
  if (!today || !calendar.some(row => row.agendaUrl && row.items.length)) throw Error("agenda_index_unavailable");
  const upcoming = calendar.filter(row => row.date >= today && civicEventDay(row.date) === row.date &&
    ["listed", "rescheduled"].includes(row.status) && row.agendaUrl && row.items.length &&
    /^meeting-[a-z0-9-]{1,192}$/.test(row.meetingId)).sort((a, b) =>
    a.date.localeCompare(b.date) || a.meetingId.localeCompare(b.meetingId));
  for (const story of items) {
    const place = getCommunityById(story.communityId);
    if (!place || !(Date.parse(story.publishedAt) <= now)) continue;
    const jurisdiction = localName(place.name);
    const matches = subjectTest(story, jurisdiction);
    if (!matches) continue;
    const links: NewsEvidence[] = [];
    const seen = new Set<string>();
    for (const row of upcoming) {
      if (localName(row.jurisdiction) !== jurisdiction || !row.agendaUrl) continue;
      for (const item of row.items) {
        if (!action.test(item.title) || excluded.test(item.title) || !matches(item.title) ||
            /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(item.title + row.body + item.item)) continue;
        const key = JSON.stringify([row.date, row.body, row.agendaUrl, item.item ?? item.title]);
        if (seen.has(key)) continue;
        seen.add(key);
        const detail = [row.body, item.item && "Item " + item.item, item.page && "Page " + item.page,
          row.status === "rescheduled" && "Rescheduled", "Listed for consideration"].filter(Boolean).join(" · ");
        links.push({ kind: "agenda", title: item.title, detail, date: row.date,
          href: "/events/" + row.meetingId, sourceUrl: row.agendaUrl });
      }
    }
    if (links.length) results.set(story.sourceUrl, links.slice(0, 3));
  }
  return results;
}

export async function newsAgendas(items: NewsSubject[], now = Date.now()): Promise<Map<string, NewsEvidence[]>> {
  if (!items.length) return new Map();
  const calendar = meetingIndex().calendar;
  const jurisdictions = new Set(items.map(item => getCommunityById(item.communityId)?.name).filter(Boolean));
  if (!calendar.some(row => row.items.length && row.agendaUrl && jurisdictions.has(localName(row.jurisdiction))))
    throw Error("agenda_index_unavailable");
  return matchNewsAgendas(items, calendar, now);
}
