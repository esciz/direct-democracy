import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { civicEventDay } from "../events/lifecycle";
import type { TimelineCase } from "../financials/timeline-types";
import type { TimelineArea } from "../financials/timelines";
import type { CurrentOfficialRuntimeRecord as Official } from "../officials/current-officeholders";
import type { NewsEvidence, NewsSubject } from "./evidence";
import { carsonCenter } from "./featured";

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const contains = (title: string, phrase: string) => (" " + title + " ").includes(" " + words(phrase) + " ");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// Use exact local timeline registrations. A city's surrounding county must not
// supply an office or a purchase absent from that city's evidence.
const sources = new Map([
  ["carson", { directory: /^https:\/\/(?:www\.)?carsoncity\.gov\//, vote: /^https:\/\/carsoncity\.granicus\.com\//,
    payment: /^https:\/\/carsoncity\.spending\.socrata\.com\// }],
  ["washoe", { directory: /^https:\/\/(?:www\.)?washoecounty\.gov\//, vote: /^https:\/\/washoe-nv\.legistar\.com\//,
    payment: /^https:\/\/washoecounty\.spending\.socrata\.com\// }],
]);

function directory(records: Official[], area: TimelineArea, now: number) {
  const local = records.filter(row => row.jurisdiction === area.name + ", Nevada" && row.communityName === area.name);
  const eligible = local.filter(row =>
    row.current_status === "active" && row.review_status === "source_backed" && row.needsReview === false &&
    /^current-official-[a-f0-9]{16}$/.test(row.id) && row.title && words(row.name).includes(" ") &&
    row.last_verified_at && Date.parse(row.last_verified_at) <= now &&
    sources.get(area.id)?.directory.test(row.source_url ?? "") &&
    local.filter(other => words(other.name) === words(row.name)).length === 1);
  if (!eligible.length) throw Error("news_directory_unavailable");
  return eligible;
}

function namedIn(text: string, row: Official) {
  // Directory entries can lead with a district rather than the actual office.
  // District number alone, surnames and changes of office are not enough.
  const commissioner = row.body_name === "Washoe County Board of County Commissioners" && row.role_category === "governing_body";
  const offices = commissioner ? ["Commissioner", row.title.split(", ")[1]] : [row.title.split(",")[0]];
  if (/\b(?:former|retired|candidate|elect|incoming)\b/.test(text)) return false;
  if (commissioner && /\bdistrict \d+\b/.test(text) && !contains(text, row.district ?? "unknown district")) return false;
  return offices.some(office => office && !/^district \d+$/i.test(office) &&
    !(office === "Chair" && contains(text, "Vice Chair " + row.name)) && contains(text, office + " " + row.name));
}

// Reviewed links bind a decision to one dated report. The old multi-office
// Axon ceiling and ledger reversals must never stand in for the new amendment.
const washoeSummary = "https://washoelife.washoecounty.gov/washoe-county/top-headlines-from-the-board-of-county-commissioners-meeting-20-41/";
function countyDecision(item: NewsSubject, officials: Official[]): NewsEvidence[] {
  if (item.communityId !== "washoe-county") return [];
  const record = { kind: "decision", date: "2026-12-15", sourceUrl: washoeSummary,
    href: "/events/meeting-washoe-county-commission-legistar-1347930" } as const;
  const summary = item.sourceUrl === washoeSummary && item.publishedAt === "2026-12-15T23:16:14Z" &&
    item.title === "Top headlines from the Board of County Commissioners meeting";
  const links: NewsEvidence[] = [];
  if (summary || (item.sourceUrl === "https://thisisreno.com/2026/12/washoe-axon-surveillance-contract-extended/" &&
      item.publishedAt === "2026-12-18T01:00:00Z" && contains(words(item.title), "Washoe County extends Axon contract"))) {
    links.push({
      ...record, title: "Board approved a second Axon amendment",
      detail: "The county reports an eight-year extension for public safety technology. The 2024 spending limit predates this amendment. The announcement does not establish a payment.",
    });
    const hill = officials.find(row => row.id === "current-official-41f8d7bea1b0e44a" &&
      row.name === "Alexis Hill" && row.title.endsWith(", Commissioner"));
    if (hill) links.push({
      kind: "official", date: record.date, title: "Commissioner Alexis Hill", href: "/officials/" + hill.id, sourceUrl: washoeSummary,
      detail: "The county quotes Hill raising privacy concerns about new technology. Her comments do not establish how she voted.",
    });
  }
  if (summary || (item.sourceUrl === "https://thisisreno.com/2026/12/washoe-county-manager-bonus-extension/" &&
      item.publishedAt === "2026-12-18T21:00:00Z" && contains(words(item.title), "Washoe County manager") &&
      /\bbonus\b/i.test(item.title))) {
    links.push({ ...record, title: "Board approved the county manager’s bonus and extension",
      detail: "The county reports a one-time performance bonus for County Manager Kate Thomas and a contract extension. The board summary does not document a payout." });
  }
  return links;
}

function people(item: NewsSubject, officials: Official[]): NewsEvidence[] {
  const headline = words(item.title);
  const excerpt = words(item.excerpt ?? "");
  // Only the manually verified announcement has evidence beyond the publisher's text.
  const feature = item.sourceUrl === carsonCenter.sourceUrl && item.publishedAt === carsonCenter.publishedAt &&
    contains(headline, "eBay") && contains(headline, "data center");
  const links: NewsEvidence[] = [];
  for (const row of officials) {
    const href = "/officials/" + row.id;
    if (feature && row.id === "current-official-818378e0f1978802" && row.name === "Lori Bagwell" && row.title === "Mayor") {
      links.push({
        kind: "official", title: "Mayor Lori Bagwell", href, date: "2026-12-18", sourceUrl: carsonCenter.primaryUrl,
        detail: "Mayor Bagwell and eBay announced the proposal together. The announcement does not establish a vote or spending approval.",
      });
      continue;
    }
    const where = namedIn(headline, row) ? "headline" : namedIn(excerpt, row) ? "publisher excerpt" : null;
    if (where) links.push({
      kind: "official", title: row.name + " · " + row.title, href, sourceUrl: row.source_url!,
      detail: "The " + where + " names this office and person. " + row.communityName + " directory checked " +
        row.last_verified_at!.slice(0, 10) + ". The directory establishes the role only.",
    });
  }
  return links;
}

type Match = { project: TimelineCase; action?: string };

function purchase(item: NewsSubject, cases: TimelineCase[], area: TimelineArea, today: string): Match | undefined {
  const texts = [item.title, item.excerpt ?? ""];
  // Keep type and leading zeroes. Reject multiple or conflicting identifiers,
  // including an unrelated contract in an otherwise matching excerpt.
  const references = new Set(texts.flatMap(text => Array.from(text.matchAll(
    /\b(contract|invoice|purchase order|po|(?:bcc|board|commission)(?: action| minutes| item)?)\s*(?:(?:no\.?|number)\s*)?#?\s*([a-z]*\d[\w-]*)\b/gi),
    ([, label, value]) => {
      const type = /^(?:bcc|board|commission)/i.test(label) ? "action" :
        /^purchase order$/i.test(label) ? "po" : label.toLowerCase();
      return type + " " + value.toLowerCase();
    })));
  if (references.size > 1) return;
  const [ref] = references;
  const matches: Match[] = [];
  for (const project of cases) {
    const votes = project.events.filter(e => e.kind === "vote");
    if (area.id === "washoe" && ref?.startsWith("action ")) {
      // E.g. Sierra Nevada Construction has three distinct approvals on the
      // same date. Resolve the actual motion instead of guessing by recency.
      const action = ref.slice(7);
      if (/^\d\d-\d{4}$/.test(action) && votes.filter(v => v.reference?.split(" · ")[0] === action).length === 1)
        matches.push({ project, action });
      continue;
    }
    if (area.id === "washoe" && votes.length !== 1) continue;
    if (ref) {
      const scoped = area.id === "washoe" && project.events.some(e =>
        e.kind === "contract" && e.day && e.day <= today && e.status === "documented" && e.reference?.toLowerCase() === ref);
      if (project.ref.toLowerCase() === ref || scoped) matches.push({ project });
      continue;
    }
    // Neither the same company nor a nearby site can establish a purchase.
    // A later Axon amendment covers related services. Require an exact
    // board action ID before linking the 2024 multi-office spending limit.
    const company = words(project.company).replace(/ (?:llc|inc)$/, "");
    const specific = area.id === "washoe" ? project.id !== "axon" && words(project.title).split(" ").length >= 2 :
      project.ref.startsWith("Contract ") && words(project.title).split(" ").length >= 3;
    if (specific && company.length >= 4 &&
        texts.map(words).some(text => contains(text, company) && contains(text, project.title))) matches.push({ project });
  }
  return matches.length === 1 ? matches[0] : undefined;
}

function spending({ project, action }: Match, area: TimelineArea, today: string): NewsEvidence[] {
  const href = "/accountability?view=timeline&communityId=" + encodeURIComponent(area.communityId) + "&case=" + encodeURIComponent(project.id);
  const recent = (kind: "vote" | "payment") => project.events
    .filter(event => event.kind === kind && event.day && civicEventDay(event.day) === event.day && event.day <= today &&
      (!action || event.reference?.split(" · ")[0] === action))
    .sort((a, b) => b.day!.localeCompare(a.day!))[0];

  const links: NewsEvidence[] = [];
  for (const kind of ["vote", "payment"] as const) {
    const event = recent(kind);
    if (!event?.day || event.status !== "documented" || !event.reference ||
        event.cents === undefined || !Number.isSafeInteger(event.cents) || event.cents <= 0) continue;
    const sourceUrl = event.sources[0]?.url;
    if (!sources.get(area.id)?.[kind].test(sourceUrl)) continue;
    const label = kind === "vote" ? event.label : "One posted payment";
    const title = action && project.events.filter(e => e.kind === "vote").length > 1 ?
      event.description.split(". ")[0] : project.title;
    const ref = area.id === "washoe" ? project.company : project.ref;
    links.push({
      kind: kind === "vote" ? "authorization" : "payment",
      title: label + " · " + dollars.format(event.cents / 100),
      detail: [ref, title, event.reference].join(" · ") +
        (kind === "vote" ? ". The minutes give this amount for this vote." :
          ". The amount covers this project’s share of one check. See the timeline for all reviewed postings."),
      date: event.day, sourceUrl, href: href + "&kind=" + kind + "#timeline-case",
    });
  }
  return links;
}

export async function newsAccountability(items: NewsSubject[], now = Date.now()): Promise<Map<string, NewsEvidence[]>> {
  const links = new Map<string, NewsEvidence[]>();
  if (!items.length) return links;
  const { reviewedCases, timelineAreas } = await import("../financials/timelines");
  const areas = timelineAreas.filter(a => sources.has(a.id) && items.some(item => item.communityId === a.communityId));
  if (!areas.length) throw Error("news_accountability_unavailable");
  const [file, { readRuntime }] = await Promise.all([
    readFile(join(process.cwd(), "data/generated/nevada-community-officials.json"), "utf8"),
    import("../financials/nevada-records"),
  ]);
  const records = JSON.parse(file).records;
  const runtime = readRuntime();
  const today = civicEventDay(new Date(now));
  if (!today) throw Error("news_invalid_day");
  for (const area of areas) {
    const officials = directory(records, area, now);
    const cases = reviewedCases(area, runtime);
    if (!cases.length) throw Error("news_purchases_unavailable");
    for (const item of items) {
      if (item.communityId !== area.communityId || !(Date.parse(item.publishedAt) <= now)) continue;
      const reviewed = countyDecision(item, officials);
      const match = reviewed.length ? undefined : purchase(item, cases, area, today);
      const evidence = reviewed.length ? reviewed : people(item, officials);
      if (match) evidence.push(...spending(match, area, today));
      if (evidence.length) links.set(item.sourceUrl, evidence);
    }
  }
  return links;
}
