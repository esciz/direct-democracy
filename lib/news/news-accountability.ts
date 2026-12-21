import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { civicEventDay } from "../events/lifecycle";
import type { TimelineCase, TimelineEvent } from "../financials/timeline-types";
import type { CurrentOfficialRuntimeRecord as Official } from "../officials/current-officeholders";
import type { NewsEvidence, NewsSubject } from "./evidence";
import { carsonCenter } from "./featured";

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const contains = (title: string, phrase: string) => (" " + title + " ").includes(" " + words(phrase) + " ");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function cityDirectory(records: Official[], now: number) {
  const city = records.filter(row => row.jurisdiction === "Carson City, Nevada" && row.communityName === "Carson City");
  const eligible = city.filter(row =>
    row.current_status === "active" && row.review_status === "source_backed" && row.needsReview === false &&
    /^current-official-[a-f0-9]{16}$/.test(row.id) && row.title && words(row.name).includes(" ") &&
    row.last_verified_at && Date.parse(row.last_verified_at) <= now &&
    /^https:\/\/(?:www\.)?carsoncity\.gov\//.test(row.source_url ?? "") &&
    city.filter(other => words(other.name) === words(row.name)).length === 1);
  if (!eligible.length) throw Error("news_directory_unavailable");
  return eligible;
}

function people(item: NewsSubject, headline: string, officials: Official[]): NewsEvidence[] {
  // The reviewed article has primary evidence beyond its headline. Bind that
  // exception to the published story and person, never just to a company name.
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
    } else if (contains(headline, row.title.split(",")[0] + " " + row.name)) {
      links.push({
        kind: "official", title: row.name + " · " + row.title, href, sourceUrl: row.source_url!,
        detail: "The headline names this office and person. City directory checked " + row.last_verified_at!.slice(0, 10) +
          ". The directory records the role only.",
      });
    }
  }
  return links;
}

function purchase(title: string, cases: TimelineCase[]) {
  const headline = words(title);
  // A city vendor may have several unrelated purchases. An exact contract or
  // invoice number wins. Never fall back to names when an identifier differs.
  const ids = Array.from(title.matchAll(/\b(contract|invoice)\b\s*(?:(?:no\.?|number)\s*)?#?\s*([a-z]*\d[\w-]*)\b/gi),
    m => (m[1] + " " + m[2]).toLowerCase());
  if (ids.length > 1) return;
  const matches = cases.filter(project => {
    if (ids.length) return project.ref.toLowerCase() === ids[0];
    const company = words(project.company).replace(/ (?:llc|inc)$/, "");
    return project.ref.startsWith("Contract ") && company.length >= 4 && words(project.title).split(" ").length >= 3 &&
      contains(headline, company) && contains(headline, project.title);
  });
  if (matches.length === 1) return matches[0];
}

function spending(project: TimelineCase, today: string): NewsEvidence[] {
  const href = "/accountability?view=timeline&communityId=carson-city&case=" + encodeURIComponent(project.id);
  const recent = (kind: TimelineEvent["kind"]) => project.events
    .filter(event => event.kind === kind && event.day && civicEventDay(event.day) === event.day && event.day <= today)
    .sort((a, b) => b.day!.localeCompare(a.day!))[0];

  const links: NewsEvidence[] = [];
  for (const kind of ["vote", "payment"] as const) {
    const event = recent(kind);
    if (!event?.day || event.status !== "documented" || !event.reference ||
        event.cents === undefined || !Number.isSafeInteger(event.cents) || event.cents <= 0) continue;
    const sourceUrl = event.sources[0]?.url;
    if (!/^https:\/\/(?:carsoncity\.granicus\.com|carsoncity\.spending\.socrata\.com)\//.test(sourceUrl)) continue;
    const label = kind === "vote" ? event.label : "One posted payment";
    links.push({
      kind: kind === "vote" ? "authorization" : "payment",
      title: label + " · " + dollars.format(event.cents / 100),
      detail: [project.ref, project.title, event.reference].join(" · ") +
        (kind === "vote" ? ". The minutes give this amount for this vote." :
          ". The amount covers this project’s share of one check. See the timeline for all reviewed postings."),
      date: event.day, sourceUrl, href: href + "&kind=" + kind + "#timeline-case",
    });
  }
  return links;
}

export async function newsAccountability(items: NewsSubject[], now = Date.now()): Promise<Map<string, NewsEvidence[]>> {
  const links = new Map<string, NewsEvidence[]>();
  const local = items.filter(item => item.communityId === carsonCenter.communityId && Date.parse(item.publishedAt) <= now);
  if (!local.length) return links;
  // Load each small public artifact once per batch. A missing required input
  // must surface as unavailable to the caller, not as a negative finding.
  const [directory, { carsonTimelines }, { readRuntime }] = await Promise.all([
    readFile(join(process.cwd(), "data/generated/nevada-community-officials.json"), "utf8"),
    import("../financials/timeline-carson"),
    import("../financials/nevada-records"),
  ]);
  const officials = cityDirectory(JSON.parse(directory).records, now);
  const cases = carsonTimelines(readRuntime());
  if (!cases.some(project => project.ref.startsWith("Contract "))) throw Error("news_purchases_unavailable");
  const today = civicEventDay(new Date(now));
  if (!today) throw Error("news_invalid_day");
  for (const item of local) {
    const project = purchase(item.title, cases);
    const evidence = people(item, words(item.title), officials);
    if (project) evidence.push(...spending(project, today));
    if (evidence.length) links.set(item.sourceUrl, evidence);
  }
  return links;
}
