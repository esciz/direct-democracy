import { publicSourceId, publicSourceUrl } from "./sources-links";
import { cache } from "react";
import { currentElectionQuestionWhere } from "@/lib/feed/current-election-questions";
import { prisma } from "@/lib/prisma";
import { publicResident, publicVoiceAccount } from "@/lib/profile/voice-policy";

// These readers serve both the organizer picker and the public detail pages.
// Do not fall back to the viewer's cookie posts, petitions, or voting history.
const limit = 24;
const jurisdiction = { select: { name: true } };
const target = { select: { id: true, fullName: true, jurisdiction } };
const reviewed = ["approved", "verified"] as const;
const open = ["ACTIVE", "ELIGIBLE_FOR_COSPONSORSHIP"] as const;

type Lookup = { names: string[]; id?: never } | { id: string; names?: never };

async function petitions(lookup: Lookup, now: Date) {
  const rows = await prisma.petition.findMany({
    where: {
      ...(lookup.names ? { jurisdiction: { name: { in: lookup.names } } } : { id: lookup.id }),
      status: { in: [...open] }, organizationId: null, creator: publicResident, createdAt: { lte: now },
    },
    select: { id: true, creatorId: true, title: true, status: true, jurisdiction, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: lookup.names ? limit : 1,
  });
  if (!rows.length) return [];
  const accounts = await prisma.identityAccount.findMany({
    where: {
      userId: { in: rows.map(row => row.creatorId) },
      status: "active", disabledAt: null, emailVerificationStatus: "verified",
    },
    select: { id: true, userId: true, status: true, disabledAt: true, emailVerificationStatus: true, email: true },
  });
  const authors = new Set(accounts.filter(publicVoiceAccount).map(a => a.userId));

  // The public civic résumé exposes only the petition title, never the body,
  // signatures, private account attributes, or unreviewed organization work.
  return rows.flatMap(row => {
    if (!authors.has(row.creatorId) || !publicSourceId(row.id) || row.id.startsWith("petition_created_") || !row.title.trim()) return [];
    return [{ id: row.id, title: row.title, date: row.createdAt, jurisdiction: row.jurisdiction.name,
      status: row.status === "ACTIVE" ? "Active" : "Eligible for cosponsorship" }];
  });
}

// Approval may come from search text outside the headline. Require the
// headline itself to identify the person before suggesting it to a group.
function namesPerson(title: string, name: string) {
  const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const headline = " " + words(title) + " ";
  const [last, first] = name.split(",").map(s => s.trim());
  return [name, first && first+" "+last].some(s => {
    const phrase = words(s || "");
    return phrase.includes(" ") && headline.includes(" "+phrase+" ");
  });
}

async function news(lookup: Lookup, now: Date) {
  const location = lookup.names ? { jurisdiction: { name: { in: lookup.names } } } : {};
  const rows = await prisma.newsMention.findMany({
    where: {
      ...(lookup.id ? { id: lookup.id } : {}),
      reviewStatus: { in: [...reviewed] }, publishedAt: { lte: now }, url: { startsWith: "https://" },
      OR: [
        { targetType: "CANDIDATE", candidate: location, officialId: null },
        { targetType: "OFFICIAL", official: location, candidateId: null },
      ],
    },
    select: { id: true, title: true, url: true, sourceName: true, publishedAt: true,
      targetId: true, targetType: true, official: target, candidate: target },
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }], take: lookup.names ? limit : 1,
  });
  // One article can mention several candidates in the same jurisdiction.
  const seen = new Set<string>();
  return rows.flatMap(row => {
    const person = row.targetType === "CANDIDATE" ? row.candidate : row.official;
    if (!row.publishedAt || !row.title.trim() || !publicSourceUrl(row.url) || !publicSourceId(row.id) ||
        !person || person.id !== row.targetId || !publicSourceId(person.id)) return [];
    const title = row.title.replaceAll("&amp;", "&").replaceAll("&quot;", '"')
      .replace(/&(?:#39|#8217|rsquo);/g, "’").replaceAll("&nbsp;", " ").trim();
    if (!namesPerson(title, person.fullName)) return [];
    const article = row.url.split("#")[0];
    if (seen.has(article)) return [];
    seen.add(article);
    return [{ id: row.id, date: row.publishedAt, title, jurisdiction: person.jurisdiction.name,
      publisher: row.sourceName.trim() || new URL(row.url).hostname, url: row.url }];
  });
}

export const publicGroupPetition = async (id: string) =>
  publicSourceId(id) ? (await petitions({ id }, new Date()))[0] ?? null : null;
export const publicGroupNews = async (id: string) =>
  publicSourceId(id) ? (await news({ id }, new Date()))[0] ?? null : null;

export const localPetitions = (names: string[], now: Date) => petitions({ names }, now);
export const localNews = (names: string[], now: Date) => news({ names }, now);

// Share the election lookup within one server render. Never reuse a prior
// request's approval, community or eligibility decisions.
const electionFilter = cache(() => currentElectionQuestionWhere(prisma));

export async function localQuestions(names: string[], scope: "local" | "state" | "national", now: Date) {
  const rows = await prisma.voteQuestion.findMany({
    where: {
      scope, jurisdiction: { name: { in: names } }, generatedFromRealData: true,
      reviewStatus: { in: [...reviewed] }, sourceUrl: { startsWith: "https://" },
      createdAt: { lte: now }, AND: [await electionFilter()],
    },
    select: { id: true, questionText: true, jurisdiction, createdAt: true, sourceUrl: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: limit,
  });
  return rows.flatMap(row => !publicSourceId(row.id) || !row.questionText.trim() || !publicSourceUrl(row.sourceUrl) ? [] :
    [{ id: row.id, title: row.questionText, jurisdiction: row.jurisdiction.name, date: row.createdAt }]);
}
