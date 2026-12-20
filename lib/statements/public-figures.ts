import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { sameOfficeholder } from "@/lib/officials/office-identity";
import review from "./figure-reviews.json";
import type { CivicStatement } from "./subject";

type Kind = "candidate" | "official";
type Figure = { kind: Kind; id: string; name: string };
type Position = typeof review.candidates[number]["positions"][number];
const candidates = review.candidates;
const minutes = review.minutes;
const officials = candidates.filter(p => p.applyToOfficial && p.officialId && p.officialName);

export const figureDirectory: Figure[] = [
  ...[...new Map(minutes.map(m => [m.id, m])).values()].map(m => ({ kind: "official" as const, id: m.id, name: m.name })),
  ...officials.map(p => ({ kind: "official" as const, id: p.officialId!, name: p.officialName! })),
  ...candidates.map(p => ({ kind: "candidate" as const, id: p.ids[0], name: p.name })),
];

// Reviewed summaries and public citations only. Vercel excludes the private
// worker trees. Regenerate this projection with scripts/review-figure-statements.ts.
const providers = new Set([
  "www.fordfornevada.com", "www.gov.nv.gov", "sandrafornevada.com", "www.stavrosfornv.com", "cisconv.co",
  "jimmarchant.com", "votetyafornevada.com", "drewfornevada.com", "www.michaelmacdougall.com",
  "andyfornevada.com", "www.nicolecannizzaro.com", "www.adrianafornevada.com",
]);

function safeSource(value: string) {
  if (value.length > 512 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
  return (providers.has(url.hostname) && !url.search && /^\/[a-z0-9/-]*$/i.test(url.pathname)) ||
    /^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=\d+&doc_id=[a-f0-9-]{36}$/.test(value);
}

const candidateIds = candidates.flatMap(p => p.ids);
const officialIds = [...new Set([...minutes.flatMap(m => [m.id, m.aliasId]), ...candidates.flatMap(p => p.officialId ? [p.officialId] : [])])];
const fields = {
  id: true, fullName: true, publicProfileId: true,
  office: { select: { title: true } },
  jurisdiction: { select: { name: true } },
  publicProfile: { select: { claimedByUserId: true } },
  issuePositions: { select: {
    issueSlug: true, evidenceUrl: true, reviewStatus: true, verificationStatus: true, derivation: true, summary: true,
  } },
} as const;

// One request-scoped batch for the directory, featured rows and profile
// previews. No names or user IDs from cookies establish a link to a speaker.
const liveProfiles = cache(async () => {
  try {
    const [campaigns, officeholders, claims] = await Promise.all([
      prisma.candidate.findMany({
        where: { id: { in: candidateIds } },
        select: { ...fields, ballotName: true, status: true, election: { select: { electionDate: true } } },
      }),
      prisma.official.findMany({ where: { id: { in: officialIds } }, select: fields }),
      prisma.publicProfile.findMany({
        where: { id: { in: [...candidateIds, ...officialIds] } }, select: { id: true, claimedByUserId: true },
      }),
    ]);
    return { campaigns, officeholders, claims };
  } catch {
    // Public copies remain readable. A write must resolve current ownership.
    return null;
  }
});
type Live = NonNullable<Awaited<ReturnType<typeof liveProfiles>>>;
type LiveFigure = Pick<Live["officeholders"][number], "issuePositions">;

function allowed(position: Position, profiles: LiveFigure[]) {
  if (!safeSource(position.url)) return false;
  // An explicit withdrawal, a changed summary, or a lower review status on
  // a known source must not be bypassed by opening an older profile alias.
  const reviewed = (status: string) => status === "verified" || status === "approved";
  return profiles.every(profile => profile.issuePositions.filter(r => r.issueSlug === position.slug)
    .every(r => r.derivation === "OFFICIAL" && reviewed(r.reviewStatus) && reviewed(r.verificationStatus)
      && r.evidenceUrl === position.url && r.summary === position.summary));
}

function statements(kind: Kind, id: string, live: Live | null): CivicStatement[] {
  const person = kind === "candidate" ? candidates.find(p => p.ids.includes(id)) : officials.find(p => p.officialId === id);
  const remarks = kind === "official" ? minutes.filter(m => m.id === id || m.aliasId === id) : [];
  if (!person && !remarks.length) return [];
  const related = person ? [...person.ids, ...(person.officialId ? [person.officialId] : [])] : [remarks[0].id, remarks[0].aliasId];
  const campaignRows = live?.campaigns.filter(p => related.includes(p.id)) ?? [];
  const officialRows = live?.officeholders.filter(p => related.includes(p.id)) ?? [];
  // The review manifest allows these exact same-source summaries to appear
  // in both roles. Resolve both links to the originating official profile.
  const shared = person?.applyToOfficial === true;
  const canonicalKind = shared ? "official" : kind;
  const profiles = shared ? [...campaignRows, ...officialRows] : kind === "candidate" ? campaignRows : officialRows;
  const owners = new Set(related);
  for (const row of [...campaignRows, ...officialRows]) {
    if (row.publicProfileId) owners.add(row.publicProfileId);
    if (row.publicProfile?.claimedByUserId) owners.add(row.publicProfile.claimedByUserId);
  }
  for (const row of live?.claims ?? []) {
    if (related.includes(row.id) && row.claimedByUserId) owners.add(row.claimedByUserId);
  }
  // Keep a single, resolvable rating thread across directory/Prisma aliases
  // and across primary/general records for the same reviewed campaign.
  const key = person ? (shared ? person.officialId! : person.ids[0]) : remarks[0].id;
  const common = { kind: canonicalKind, key, authorId: key, href: "/" + canonicalKind + "s/" + key, form: "summary" as const, ownerIds: [...owners] };
  if (person) {
    if (campaignRows.some(row => row.status === "NEEDS_REVIEW" || row.office?.title !== person.office ||
      row.jurisdiction.name !== "Nevada" || row.election.electionDate.getUTCFullYear() !== person.year ||
      ![row.fullName, row.ballotName].some(name => name && [person.name, ...person.aliases].includes(name.replaceAll('"', ""))))) return [];
    if (shared && officialRows.some(row => ![person.officialName, ...person.aliases].includes(row.fullName) ||
      row.office.title !== person.officialOffice || row.jurisdiction.name !== "Nevada")) return [];
    const author = shared ? person.officialName! : person.name;
    const context = shared
      ? "Governor’s office priorities · shared by the official and " + person.year + " candidate profiles"
      : "Nevada " + person.office + " campaign · " + person.year;
    return person.positions.filter(p => allowed(p, profiles)).map(p => ({
      ...common, author, text: p.summary, source: p.url,
      context: p.issue + " · " + context + " · source reviewed " + person.reviewed,
    }));
  }
  if (officialRows.some(row => !sameOfficeholder({ id: row.id, name: row.fullName, officeTitle: row.office.title,
    jurisdictionName: row.jurisdiction.name }, remarks[0].name, remarks[0].seat, "Carson City"))) return [];
  return remarks.filter(m => safeSource(m.url)).map(m => ({
    ...common, author: m.name, date: m.date, text: m.summary, source: m.url,
    context: "Carson City · " + m.seat + " · public comment in meeting minutes, item " + m.item,
  }));
}

export async function figureStatements(kind: Kind, id: string, options: { requireOwnershipCheck?: boolean } = {}): Promise<CivicStatement[]> {
  if (!(kind === "candidate" ? candidateIds : officialIds).includes(id)) return [];
  const live = await liveProfiles();
  if (options.requireOwnershipCheck && !live) return [];
  return statements(kind, id, live);
}

export async function featuredFigures(): Promise<CivicStatement[]> {
  const live = await liveProfiles();
  return figureDirectory.filter(f => f.id.startsWith("current-official-") ||
    (f.kind === "candidate" && candidates.some(p => p.ids[0] === f.id && p.office === "Governor")))
    .flatMap(f => statements(f.kind, f.id, live).slice(0, 1));
}
