import assert from "node:assert/strict";
import { type CivicStatement, statementHref, statementId } from "../lib/statements/subject";
import {
  choiceKeys, emptyRatings, historySnapshot, publicCitation, RatingError, ratingKey, ratingSummary, ratingView,
  resolveRatingTarget, updateRating, type RatingMember,
} from "../lib/statements/ratings";

// In-memory examples only. No live actions, accounts, external links, or storage.
const statement: CivicStatement = {
  kind: "official", form: "summary", key: "public:example", author: "Example",
  authorId: "speaker-id", ownerIds: ["owner-account", "owner-profile"], text: "The committee met on May 8.",
  context: "Committee minutes", href: "/officials/example", source: "https://city.example.org/minutes",
};
const id = statementId(statement);
const path = statementHref(statement);
const member = { id: "first-person", accountId: "first-account", moderator: false };
const other = { id: "second-person", accountId: "second-account", moderator: false };
const reviewer = { id: "reviewer", accountId: "admin-account", moderator: true };
const author = { ...reviewer, accountId: "owner-account" };
const data = emptyRatings();
const view = (actor: RatingMember | null) => ratingView(data, id, statement, actor);
const reason = "The minutes on page 3 give the date.";
const evidence = { choice: "supports", citation: "https://city.example.org/minutes.pdf#page=3", reason };
function apply(actor: RatingMember | null, intent: string, revision = "", extra: Record<string, string> = {}) {
  const fields = new FormData();
  for (const [key, value] of Object.entries({ intent, revision, ...extra })) fields.set(key, value);
  return updateRating(data, id, statement, actor, fields);
}
function denial(code: string) {
  return (error: unknown) => error instanceof RatingError && error.message === code;
}

async function checkTargets() {
  const target = await resolveRatingTarget(path, async (candidate, options) => {
    assert.equal(candidate, path);
    assert.equal(options.requireOwnershipCheck, true);
    return statement;
  });
  assert.equal(target.id, id);
  for (const changed of [
    null, { ...statement, text: "Updated" }, { ...statement, source: "https://other.org/page" },
    { ...statement, authorId: "other-id" }, { ...statement, date: "2027-01-01" },
  ]) {
    await assert.rejects(resolveRatingTarget(path, async () => changed), denial("changed"));
  }
  for (const invalid of ["//example.org", path + "?next=bad", path + "#ratings", "/statements/official/../" + id]) {
    await assert.rejects(resolveRatingTarget(invalid, async () => assert.fail("Invalid target reached resolver")), denial("changed"));
  }
  assert.notEqual(ratingKey(id), ratingKey(statementId({ ...statement, context: "Later version" })));
  assert.throws(() => ratingKey("../private"), denial("changed"));
}

for (const input of [
  "javascript:alert(1)", "data:text/plain,example", "//other.org/path", "/\\other.org/path",
  "http://example.org/topic", "https://account:password@example.org/record",
  "https://user@example.org/record", "https://localhost/secret", "https://192.168.1.2/report",
  "https://[::1]/private", "https://agency.local/record", "https://city.example.org/",
  "https://agency.gov/record?access_token=secret", "https://agency.gov/x?x-amz-signature=secret",
  "/account/verification", "/messages/secret", "/admin", "/api/private", "/records/../profile",
  "/records%2F%2Fmalicious", "https://www.directyourdemocracy.com/auth?next=dest",
]) assert.equal(publicCitation(input), null, input);
assert.equal(publicCitation(evidence.citation), evidence.citation);
assert.equal(publicCitation("/records?section=campaigns"), "/records?section=campaigns");
assert.equal(publicCitation("https://www.directyourdemocracy.com/events/board"), "/events/board");

assert.throws(() => apply(null, "rate", "", evidence), denial("signin"));
for (const owner of [author, { ...member, id: "owner-profile" }, { ...member, id: "speaker-id" }]) {
  assert.throws(() => apply(owner, "rate", "", evidence), denial("self"));
}
for (const invalid of ["", "__proto__", "constructor", "true"]) {
  assert.throws(() => apply(member, "rate", "", { ...evidence, choice: invalid }), denial("choice"));
}
assert.throws(() => apply(member, "rate", "", { ...evidence, citation: "/auth" }), denial("citation"));
for (const invalid of ["   ", "Too short", "a".repeat(401), "My email is name@example.org"]) {
  assert.throws(() => apply(member, "rate", "", { ...evidence, reason: invalid }), denial("reason"));
}
assert.equal(data.entries.length, 0);
assert.equal(apply(member, "rate", "", { ...evidence, id: "forged", moderator: "true" }), "saved");
assert.equal(view(member).mine?.choice, "supports");
assert.equal(view(other).mine, null);
assert.throws(() => apply(member, "rate", "", evidence), denial("stale"));

const first = view(member).revision;
for (const choice of choiceKeys) {
  apply(member, "rate", view(member).revision, { ...evidence, choice });
  const counts = ratingSummary(data);
  assert.equal(counts.total, 1);
  assert.equal(counts[choice], 1);
}
assert.throws(() => apply(member, "withdraw", first), denial("stale"));
assert.throws(() => apply(other, "withdraw", view(member).revision), denial("stale"));
assert.throws(() => apply(member, "report", view(member).revision), denial("self"));
const revision = view(member).revision;
apply(other, "report", revision);
apply(other, "report", revision);
assert.equal(view(reviewer).entries[0].reportCount, 1);
assert.equal(view(other).entries[0].reported, true);
assert.equal(view(null).entries[0].reportCount, 0);
for (const actor of [author, other]) {
  assert.throws(() => apply(actor, "hide", revision, { moderator: "true" }), denial("restricted"));
}
for (const key of [member.id, member.accountId, other.id, other.accountId, data.entries[0].member, ...data.entries[0].reports]) {
  assert(!JSON.stringify(view(null)).includes(key));
}
apply(reviewer, "dismiss", revision);
assert.equal(view(other).entries[0].reported, false);
apply(reviewer, "hide", view(member).revision);
assert.equal(view(null).entries.length, 0);
assert.equal(view(null).summary.total, 0);
assert.equal(view(reviewer).entries[0].hidden, true);
assert.equal(view(member).held, true);
assert.equal(apply(member, "rate", view(member).revision, evidence), "held");
assert.equal(view(null).summary.total, 0);
apply(reviewer, "restore", view(member).revision);
apply(other, "rate", "", { ...evidence, choice: "mixed" });
assert.deepEqual(ratingSummary(data), { total: 2, mixed: 1, supports: 1, contradicts: 0, insufficient: 0 });
apply(member, "withdraw", view(member).revision);
assert.equal(view(member).mine, null);
assert.equal(ratingSummary(data).total, 1);
assert.throws(() => apply(member, "rate", "", evidence), denial("stale"));
assert.equal(apply(member, "rate", view(member).revision, evidence), "saved");

// Legacy rows stay readable without a guessed timestamp. Only active evidence
// participates in dispute state and recency, independent of moderation rights.
const stamp = historySnapshot(data).last!;
assert.equal(new Date(stamp).toISOString(), stamp);
assert(!historySnapshot(data).disputed);
apply(other, "rate", view(other).revision, { ...evidence, choice: "contradicts", updated: "2099-01-01" });
assert(historySnapshot(data).disputed);
assert.notEqual(historySnapshot(data).last, "2099-01-01");
apply(reviewer, "hide", view(other).revision);
assert(!historySnapshot(data).disputed);
apply(reviewer, "restore", view(other).revision);
assert(historySnapshot(data).disputed);
apply(other, "withdraw", view(other).revision);
assert(!historySnapshot(data).disputed);
const legacy = structuredClone(data);
for (const row of legacy.entries) if (row.evidence) delete row.evidence.updated;
assert.equal(historySnapshot(legacy).last, undefined);
assert.equal(historySnapshot(legacy).summary.total, 1);

const resident: CivicStatement = { ...statement, authorId: author.id, kind: "resident", form: "original" };
const target = statementId(resident);
const corrections = emptyRatings();
const show = (actor: RatingMember | null) => ratingView(corrections, target, resident, actor);
const correction = { reason: "I misstated the date. Page 3 lists May 9.", citation: evidence.citation };
function change(actor: RatingMember | null, intent: string, revision = "", extra: Record<string, string> = {}, subject = resident) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ intent, revision, ...extra })) form.set(key, value);
  return updateRating(corrections, target, subject, actor, form);
}
assert(show(author).canCorrect);
assert(!show(other).canCorrect);
assert(!show(null).canCorrect);
assert.throws(() => change(null, "correct", "", correction), denial("signin"));
const alias = { ...member, accountId: author.accountId };
for (const user of [member, alias, { ...member, id: "owner-profile" }, { ...member, accountId: author.id }]) {
  assert.throws(() => change(user, "correct", "", correction), denial("restricted"));
}
for (const subject of [
  statement, { ...resident, author: "" }, { ...resident, authorId: undefined },
  { ...resident, kind: "candidate" as const }, { ...resident, kind: "official" as const },
  { ...resident, form: "summary" as const }, { ...resident, form: "quote" as const },
]) assert.throws(() => change(author, "correct", "", correction, subject), denial("restricted"));
for (const kind of ["resident", "discussion", "video", "announcement"] as const) {
  const subject = { ...resident, kind };
  assert(ratingView(emptyRatings(), statementId(subject), subject, author).canCorrect);
}
assert.throws(() => change(author, "correct", "", correction, { ...resident, text: "Edited" }), denial("changed"));
assert.throws(() => change(author, "correct", "", { ...correction, citation: "/profile" }), denial("citation"));
assert.throws(() => change(author, "correct", "", { ...correction, reason: "Short" }), denial("reason"));
assert.throws(() => change(author, "rate", "", evidence), denial("self"));
assert.equal(change(author, "correct", "", { ...correction, choice: "supports" }), "corrected");
const initial = show(author).correctionRevision;
assert(initial);
const firstNote = historySnapshot(corrections);
assert.equal(firstNote.summary.total, 0);
assert.equal(firstNote.correction?.text, correction.reason);
assert.equal(firstNote.correction?.citation, correction.citation);
assert.equal(firstNote.correction?.updated, firstNote.last);
assert.equal(new Date(firstNote.last!).toISOString(), firstNote.last);
assert.equal(show(null).entries.length, 0);
assert.equal(show(null).correction?.reason, correction.reason);
assert.throws(() => change(author, "report", initial), denial("self"));
assert.throws(() => change(author, "hide", initial), denial("self"));
assert.throws(() => change(alias, "withdrawCorrection", initial), denial("restricted"));
assert.throws(() => change(author, "correct", "", correction), denial("stale"));
assert.equal(change(author, "correct", initial, { ...correction, reason: "Correction. The date was June 9." }), "corrected");
assert.throws(() => change(author, "withdrawCorrection", initial), denial("stale"));
assert.throws(() => change(member, "report", initial), denial("stale"));
const active = show(author).correctionRevision;
assert.equal(historySnapshot(corrections).correction?.text, "Correction. The date was June 9.");
change(member, "report", active);
change(member, "report", active);
const moderator = { ...reviewer, id: "other-moderator" };
assert.equal(show(moderator).correction?.reportCount, 1);
assert.equal(show(null).correction?.reportCount, 0);
assert.throws(() => change(other, "hide", active), denial("restricted"));
for (const key of [author.id, author.accountId, member.id, corrections.correction!.member, ...corrections.correction!.reports]) {
  assert(!JSON.stringify(historySnapshot(corrections)).includes(key));
  assert(!JSON.stringify(show(null)).includes(key));
}
change(moderator, "dismiss", active);
assert.equal(show(member).correction?.reported, false);
change(moderator, "hide", show(author).correctionRevision);
assert.equal(show(moderator).correction?.hidden, true);
assert.equal(show(null).correction, null);
assert.equal(show(other).myCorrection, null);
assert.equal(historySnapshot(corrections).correction, null);
assert.equal(historySnapshot(corrections).last, undefined);
assert.equal(change(author, "correct", show(author).correctionRevision, correction), "held");
assert(!JSON.stringify(show(null)).includes(correction.reason));
change(moderator, "restore", show(author).correctionRevision);
assert.equal(historySnapshot(corrections).correction?.text, correction.reason);
change(member, "rate", "", evidence);
assert.equal(historySnapshot(corrections).summary.total, 1);
change(author, "withdrawCorrection", show(author).correctionRevision);
assert.equal(historySnapshot(corrections).correction, null);
assert.equal(historySnapshot(corrections).summary.total, 1);
assert.equal(show(null).entries.length, 1);
assert(!JSON.stringify(corrections).includes(correction.reason));
assert.throws(() => change(author, "correct", "", correction), denial("stale"));

checkTargets().then(() => console.log("Statement binding, cited author corrections, dated disputes, privacy and moderation passed."));
