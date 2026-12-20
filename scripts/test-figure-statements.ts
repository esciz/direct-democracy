import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { figureDirectory, figureStatements, featuredFigures } from "../lib/statements/public-figures";
import review from "../lib/statements/figure-reviews.json";
import { ownsStatement } from "../lib/statements/ratings";
import { parseStatementPath, statementHref } from "../lib/statements/subject";

// No live Prisma connections. Replace the lazy proxy's backing object only
// for this test process. Exercise withdrawals, bad aliases and missing claims.
async function main() {
  const original = globalThis.prisma;
  let candidateRows: unknown[] = [];
  let officialRows: unknown[] = [];
  let unavailable = false;
  globalThis.prisma = {
    candidate: { findMany: async () => candidateRows },
    official: { findMany: async () => officialRows },
    publicProfile: { findMany: async () => { if (unavailable) throw new Error("offline"); return []; } },
  } as unknown as PrismaClient;
  try {
    assert.equal(figureDirectory.length, 15);
    const featured = await featuredFigures();
    assert.deepEqual(featured.map(r => r.author), ["Lori Bagwell", "Maurice White", "Aaron D. Ford", "Joe Lombardo"]);
    assert.equal(featured[0].date, "2024-09-05");
    assert.equal(featured[1].date, "2026-03-19");
    assert(!featured[2].date && featured[2].context.includes("reviewed 2026-07-22"));
    const paths = new Set<string>();
    for (const { kind, id, name } of figureDirectory) {
      const rows = await figureStatements(kind, id);
      assert(rows.length);
      const shared = review.candidates.find(p => p.applyToOfficial && p.ids.includes(id));
      if (shared) {
        const office = await figureStatements("official", shared.officialId!);
        assert.deepEqual(rows.map(statementHref), office.map(statementHref));
        assert(rows.every(r => r.kind === "official" && r.context.includes("shared by")));
        continue;
      }
      for (const statement of rows) {
        assert.equal(statement.author, name);
        assert.equal(statement.authorId, id);
        assert.equal(statement.form, "summary");
        assert.equal(statement.href, "/" + kind + "s/" + id);
        assert(statement.source?.startsWith("https://"));
        const path = statementHref(statement);
        const parsed = parseStatementPath(path);
        assert(parsed && parsed.kind === kind && parsed.key === id);
        assert(!paths.has(path));
        paths.add(path);
      }
    }
    assert.equal(paths.size, 55);
    for (const candidate of review.candidates) {
      const canonical = (await figureStatements("candidate", candidate.ids[0])).map(statementHref);
      for (const id of candidate.ids) assert.deepEqual((await figureStatements("candidate", id)).map(statementHref), canonical);
      if (candidate.officialId && !candidate.applyToOfficial) assert.deepEqual(await figureStatements("official", candidate.officialId), []);
    }
    for (const record of review.minutes) {
      const primary = await figureStatements("official", record.id);
      const aliases = await figureStatements("official", record.aliasId);
      assert.deepEqual(primary.map(statementHref), aliases.map(statementHref));
      assert(primary.some(s => s.date === record.date && s.source === record.url));
    }
    for (const invalid of ["", "../admin", "profile_fixture", "https://example.org", "current-official-missing"]) {
      assert.deepEqual(await figureStatements("official", invalid), []);
      assert.deepEqual(await figureStatements("candidate", invalid), []);
    }

    const candidate = review.candidates[0], position = candidate.positions[0];
    const row = {
      id: candidate.ids[1], office: { title: candidate.office }, jurisdiction: { name: "Nevada" },
      status: "FILED", fullName: candidate.name, ballotName: null, election: { electionDate: new Date("2026-11-03") },
      publicProfileId: "linked-profile", publicProfile: { claimedByUserId: "member-owner" }, issuePositions: [],
    };
    candidateRows = [row];
    const [owned] = await figureStatements("candidate", candidate.ids[0], { requireOwnershipCheck: true });
    assert(ownsStatement(owned, { id: "member-owner", accountId: "login", moderator: false }));
    assert(!ownsStatement(owned, { id: "other-member", accountId: "other-login", moderator: false }));
    assert.equal(statementHref(owned), statementHref(featured[2]));
    assert.doesNotMatch(statementHref(owned), /member-owner|linked-profile/);
    const claim = { issueSlug: position.slug, evidenceUrl: position.url, summary: position.summary,
      derivation: "OFFICIAL", reviewStatus: "verified", verificationStatus: "verified" };
    for (const changes of [{ reviewStatus: "rejected" }, { verificationStatus: "pending_review" },
      { derivation: "INFERRED" }, { evidenceUrl: "javascript:unsafe" }, { summary: "Changed" }]) {
      candidateRows = [{ ...row, issuePositions: [{ ...claim, ...changes }] }];
      const other = await figureStatements("candidate", candidate.ids[0]);
      assert.equal(other.length, candidate.positions.length - 1);
      assert(!other.some(s => s.text === position.summary));
    }
    candidateRows = [{ ...row, office: { title: "Lieutenant Governor" } }];
    assert.deepEqual(await figureStatements("candidate", candidate.ids[0]), []);
    officialRows = [{ id: review.minutes[0].aliasId, fullName: "A different mayor",
      office: { title: "Mayor" }, jurisdiction: { name: "Carson City" }, issuePositions: [] }];
    assert.deepEqual(await figureStatements("official", review.minutes[0].id), []);
    const dual = review.candidates.find(p => p.applyToOfficial)!;
    const campaign = { ...row, id: dual.ids[1], fullName: dual.name };
    candidateRows = [campaign];
    officialRows = [{ id: dual.officialId, fullName: dual.officialName, office: { title: dual.officialOffice },
      jurisdiction: { name: "Nevada" }, issuePositions: [], publicProfile: { claimedByUserId: "official-owner" } }];
    for (const alias of dual.ids) {
      const candidates = await figureStatements("candidate", alias, { requireOwnershipCheck: true });
      const official = await figureStatements("official", dual.officialId!, { requireOwnershipCheck: true });
      assert.equal(candidates.length, 5);
      assert.deepEqual(candidates.map(statementHref), official.map(statementHref));
      assert(candidates.every(s => s.authorId === dual.officialId && s.href === "/officials/" + dual.officialId));
      assert(official.every(s => s.ownerIds?.includes("official-owner") && s.ownerIds.includes("member-owner")));
      assert.equal(statementHref(official[0]), statementHref(featured[3]));
    }
    candidateRows = [{ ...campaign, issuePositions: [{ ...claim, issueSlug: dual.positions[0].slug, reviewStatus: "rejected" }] }];
    assert.equal((await figureStatements("official", dual.officialId!)).length, 4);
    unavailable = true;
    assert.equal((await figureStatements("official", review.minutes[0].id)).length, 2);
    assert.deepEqual(await figureStatements("official", review.minutes[0].id, { requireOwnershipCheck: true }), []);
    assert.deepEqual(await figureStatements("candidate", candidate.ids[0], { requireOwnershipCheck: true }), []);
    console.log("Public figure links, ownership and review gates passed for %d profiles and %d paths.", figureDirectory.length, paths.size);
  } finally {
    globalThis.prisma = original;
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
