// Vercel omits the worker manifests. Project public statements only from
// these reviewed batches. Check against a full release before regenerating.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { sameOfficeholder } from "../lib/officials/office-identity";

const read = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8"));
type Profile = {
  key: string;
  candidate: { aliases: string[]; officeContains: string; electionYear: number };
  official?: { aliases: string[]; officeContains: string };
  applyPositionsToOfficial?: boolean;
  profile: Record<string, { url: string }>;
  positions: { issueText: string; issueSlug: string; summary: string; source: string; evidenceUrl?: string }[];
};
type Listing = { entityId: string; entityType: string; name: string; office: string; jurisdiction: string; electionYear: number };
const listings = read<{ records: Listing[] }>("data/generated/nevada-financial-coverage.json").records;
const directory = read<{ records: { id: string; name: string; title: string; jurisdiction: string; review_status: string; needsReview: boolean }[] }>(
  "data/generated/nevada-community-officials.json").records;
const items = read<{
  item_number: string; meeting_id: string; source_url: string; source_text: string; source_document_hash: string;
}[]>("data/generated/public-meeting-items-runtime.json");

// Names, offices and year must all match. One person can have two imported
// election profiles. Keep those IDs distinct when making statement links.
const batches = ["2026-nevada-governor", "2026-nevada-statewide-executive"];
const candidates = batches.flatMap(batch => {
  const data = read<{ version: number; batch: { reviewedAt: string }; profiles: Profile[] }>(
    "data/manual-sources/candidate-profiles/" + batch + ".json");
  assert.equal(data.version, 1);
  const reviewed = new Date(data.batch.reviewedAt).toISOString().slice(0, 10);
  return data.profiles.map(p => {
    const { electionYear: year, officeContains: office, aliases } = p.candidate;
    const matches = listings.filter(r => r.entityType === "candidate" && r.jurisdiction === "Nevada" &&
      r.electionYear === year && r.office === office && aliases.includes(r.name.replaceAll('"', "")))
      .sort((a, b) => b.entityId.localeCompare(a.entityId));
    assert(matches.length && new Set(matches.map(m => m.name)).size === 1, "Check candidate identity " + p.key);
    const officials = listings.filter(r => r.entityType === "official" && r.jurisdiction === "Nevada" &&
      p.official && r.office.includes(p.official.officeContains) && p.official.aliases.includes(r.name));
    assert.equal(officials.length, p.official ? 1 : 0, p.key);
    const [official] = officials;
    const positions = p.positions.flatMap(s => {
      assert(["campaign", "position", "official"].includes(s.source));
      const source = new URL(p.profile[s.source + "Source"].url);
      const evidence = new URL(s.evidenceUrl ?? source.href);
      assert(evidence.protocol === "https:" && evidence.origin === source.origin &&
        !evidence.username && !evidence.password && !evidence.search && !evidence.hash);
      // Three reviewed summaries point to pages on unrelated topics. Hold
      // those links for manual verification instead of guessing replacements.
      if (p.key === "nicole-cannizzaro-2026-attorney-general" &&
        ["/schools", "/veterans-and-military-families", "/health-care"].includes(evidence.pathname)) return [];
      assert(s.issueText && s.issueSlug && s.summary && s.summary.length < 800);
      return [{ issue: s.issueText, slug: s.issueSlug, summary: s.summary, url: evidence.href }];
    });
    assert(positions.length && (!p.applyPositionsToOfficial || official));
    return { key: p.key, reviewed, name: matches[0].name, aliases, office, year, ids: matches.map(r => r.entityId),
      officialId: official?.entityId, officialOffice: official?.office, officialName: official?.name,
      applyToOfficial: p.applyPositionsToOfficial === true, positions };
  });
});

// Fixed, reviewed excerpts. The exact sentence, minutes document digest and
// speaker's seat must agree. Never extract claims from a motion or vote.
const passages = [
  {
    id: "current-official-818378e0f1978802", name: "Lori Bagwell", seat: "Mayor", date: "2024-09-05", item: "5",
    hash: "3aa53e1aca1f54ecebf9741dcc6654de6b558edfbe3e63418fa5e4d6df1f6662",
    excerpt: "Mayor Bagwell encouraged volunteer groups to help maintain sections of the Lone Mountain Cemetery all year round.",
    summary: "Bagwell encouraged volunteer groups to care for sections of Lone Mountain Cemetery throughout the year.",
  },
  {
    id: "current-official-ff8eceeefa9a4051", name: "Maurice White", seat: "Supervisor, Ward 2", date: "2026-03-19", item: "20",
    hash: "f63a10e8a1aae7b8d2612da2433e36fe4ebcceba2f07ef1750dc8a5021498b3c",
    excerpt: "Supervisor White suggested that the organization collaborate with Xquisite and Northern Nevada Dream Center.",
    summary: "White suggested that Victory Outreach work with Xquisite and Northern Nevada Dream Center.",
  },
  {
    id: "current-official-818378e0f1978802", name: "Lori Bagwell", seat: "Mayor", date: "2024-06-06", item: "22",
    hash: "77020b1523fde0a0df272db252150d4f5fbea8aa6056bcf0defb5120975ec950",
    excerpt: "Chair Bagwell noted that the Redevelopment Authority provided funding for the event; however, it had no jurisdiction over the venue.",
    summary: "Bagwell said the Redevelopment Authority helped fund the July 4 fireworks and had no authority over the venue.",
  },
];
const minutes = passages.map(({ id, name, seat, date, item, hash, excerpt, summary }) => {
  assert(directory.some(r => r.id === id && r.name === name && r.title === seat && r.jurisdiction === "Carson City, Nevada"
    && r.review_status === "source_backed" && !r.needsReview), id);
  const aliases = listings.filter(r => r.entityType === "official" &&
    sameOfficeholder({ id, name, officeTitle: seat, jurisdictionName: "Carson City" }, r.name, r.office, r.jurisdiction));
  assert.equal(aliases.length, 1);
  const rows = items.filter(r => r.meeting_id.startsWith("meeting-carson-city-board-of-supervisors-") &&
    r.meeting_id.includes(date) && r.item_number === item && r.source_document_hash === hash && r.source_text?.includes(excerpt));
  assert.equal(rows.length, 1, date);
  const [row] = rows;
  if (name === "Maurice White") assert(row.source_text.includes("Victory Outreach"));
  if (item === "22") assert(row.source_text.includes("July 4th fireworks"));
  assert.match(row.source_url, /^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=\d+&doc_id=[a-f0-9-]{36}$/);
  return { id, aliasId: aliases[0].entityId, name, seat, date, item, summary, url: row.source_url };
});
const path = "lib/statements/figure-reviews.json";
const encoded = JSON.stringify({ candidates, minutes }, null, 2) + "\n";
if (process.argv.includes("--write")) writeFileSync(path, encoded);
else assert.equal(readFileSync(path, "utf8") === encoded, true, "Reviewed figure projection changed. Review source changes before running --write.");
console.log("Verified %d campaign summaries and %d meeting statements.", candidates.flatMap(c => c.positions).length, minutes.length);
