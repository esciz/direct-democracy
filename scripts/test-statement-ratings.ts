import assert from "node:assert/strict";
import { type CivicStatement, statementHref, statementId } from "../lib/statements/subject";
import {
  choiceKeys, emptyRatings, publicCitation, RatingError, ratingKey, ratingSummary, ratingView,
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

checkTargets().then(() => console.log("Statement binding, citations, ownership, revision checks, distribution, privacy and moderation passed."));
