import assert from "node:assert/strict";
import { draftKey, ownedDrafts, savePrivateDraft } from "../lib/candidates/private-drafts";
import type { CandidateDraftSummary } from "../types/domain";
import { announce, withdraw, type Announcement } from "../lib/candidates/announcements";
import { canReviewRequest, voicePolicy, type VoiceAccount } from "../lib/voices/policy";

const now = Date.UTC(2026, 11, 19);
const before = new Date(now - 1);
const after = new Date(now + 1);
const claim = {
  claimType: "voter", status: "matched", reviewerId: "reviewer", reviewedAt: before, verifiedAt: before,
  expiresAt: after, revocationReason: null,
};
const grant = {
  id: "voice-request-1", status: "active", grantedBy: "reviewer", grantedAt: before, capabilities: ["create_debates", "announce_candidacy"],
  expiresAt: null, revokedAt: null, suspendedAt: null,
};
const account: VoiceAccount = {
  id: "account", userId: "profile", role: "citizen", status: "active", disabledAt: null,
  emailVerificationStatus: "verified", verificationClaims: [claim], trustedCitizenGrants: [grant],
};
function access(patch: Partial<VoiceAccount>) {
  return voicePolicy({ ...account, ...patch }, now);
}
assert.equal(access({}).trusted, true);
assert(!access({ role: "trustedCitizen", trustedCitizenGrants: [{ ...grant, status: "suspended" }] }).trusted);
for (const capabilities of [[], ["create_debates"], ["announce_candidacy"]]) {
  assert(!access({ trustedCitizenGrants: [{ ...grant, capabilities }] }).trusted);
}
assert.equal(access({ role: "trustedCitizen", trustedCitizenGrants: [] }).trusted, true);
assert.equal(access({ verificationClaims: [{ ...claim, reviewedAt: null, reviewerId: "automated_voter_file_provider" }] }).trusted, true);
const applicant = { ...account, trustedCitizenGrants: [], followerCount: 1_000_000, isVerifiedVoter: true };
assert.equal(access(applicant).trusted, false);
assert.equal(access(applicant).canRequest, true);
for (const role of ["citizen", "candidate", "official", "admin", "moderator", "platform_admin"]) {
  assert.equal(access({ ...applicant, role }).trusted, false);
}
for (const denial of [
  { status: "pending_manual_review" }, { claimType: "residency" }, { reviewerId: null },
  { reviewerId: "account" }, { reviewerId: "profile" }, { reviewedAt: null }, { verifiedAt: null },
  { verifiedAt: after }, { expiresAt: new Date(now) }, { revocationReason: "revoked" },
]) {
  assert.equal(access({ verificationClaims: [{ ...claim, ...denial }] }).trusted, false);
}
for (const denial of [
  { grantedBy: "account" }, { grantedBy: "profile" }, { grantedBy: "" }, { status: "pending" },
  { status: "declined" }, { expiresAt: before }, { grantedAt: after }, { revokedAt: before }, { suspendedAt: before },
]) {
  assert.equal(access({ trustedCitizenGrants: [{ ...grant, ...denial }] }).trusted, false);
}
for (const denial of [
  { status: "disabled" }, { disabledAt: before }, { verificationClaims: [] }, { emailVerificationStatus: "unverified" },
]) {
  assert.equal(access(denial).trusted, false);
  assert.equal(access(denial).canRequest, false);
}

const pending = { ...account, trustedCitizenGrants: [{ ...grant, status: "pending", grantedBy: "account" }] };
assert.equal(access(pending).pending, true);
assert.equal(access(pending).canRequest, false);
const manager = { accountId: "admin", canReview: true };
assert(canReviewRequest(manager, pending, grant.id, "approve", now));
assert(!canReviewRequest({ ...manager, canReview: false }, pending, grant.id, "approve", now));
assert(!canReviewRequest({ ...manager, accountId: account.id }, pending, grant.id, "approve", now));
assert(!canReviewRequest(manager, pending, grant.id, "approve", now + 100));
assert(!canReviewRequest(manager, pending, grant.id, "unknown", now));
assert(!canReviewRequest(manager, pending, grant.id, "revoke", now));
assert(!canReviewRequest(manager, account, grant.id, "approve", now));
assert(canReviewRequest(manager, account, grant.id, "revoke", now));
assert(!canReviewRequest(manager, account, "other", "revoke", now));

const rows: Announcement[] = [];
const race = {
  id: "race", officeTitle: "Supervisor", jurisdictionName: "Test City", electionDate: "2027-09-01T00:00:00Z",
  electionStatus: "UPCOMING" as const,
};
const actor = { accountId: "owner", profileId: "profile", trusted: true, anonymous: false, moderator: false };
const form = {
  id: "notice", statement: "A public statement", consent: true, promises: [], expectedRevision: "",
  officeTitle: "Forged office", accountId: "forged", role: "official",
};
for (const denial of [{ trusted: false }, { anonymous: true }, { profileId: null }]) {
  assert.throws(() => announce(rows, { ...actor, ...denial }, race, form, now));
}
assert.throws(() => announce(rows, actor, race, { ...form, consent: false }, now));
assert.throws(() => announce(rows, actor, { ...race, isCommunityVoteOnly: true }, form, now));
assert.equal(rows.length, 0);
assert.equal(announce(rows, actor, race, form, now), "notice");
assert.equal(rows[0].office, race.officeTitle);
assert.equal(rows[0].accountId, actor.accountId);
assert.equal(rows[0].electionDay, "2027-09-01");
assert(!("role" in rows[0]));
assert.throws(() => announce(rows, actor, race, form, now + 1));
const revision = rows[0].revision;
assert.equal(announce(rows, actor, { ...race, electionDate: "2026-11-03" }, { ...form, expectedRevision: revision }, now + 1), "notice");
assert.equal(rows.length, 1);
assert.equal(rows[0].electionDay, null);
assert.throws(() => withdraw(rows, actor, "notice", revision));
assert.throws(() => withdraw(rows, { ...actor, accountId: "other" }, "notice", rows[0].revision));
withdraw(rows, { ...actor, trusted: false }, "notice", rows[0].revision);
assert.equal(rows.length, 0);
const stored: CandidateDraftSummary[] = [];
const legacy: CandidateDraftSummary = {
  id: "first", userId: "owner", electionId: "race", officeSought: "Mayor", jurisdictionName: "Test City",
  electionTitle: "Example", electionDate: "2028-01-01", bio: "Local text", campaignPromises: [],
  isPublished: false, createdAt: before.toISOString(), updatedAt: before.toISOString(),
};
assert.notEqual(draftKey("owner"), draftKey("other"));
assert.deepEqual(ownedDrafts("other", stored, [legacy]), []);
assert.equal(ownedDrafts("owner", stored, [legacy])[0].origin, "browser");
assert.equal(stored.length, 0);
assert.throws(() => savePrivateDraft(stored, "other", legacy, ""));
savePrivateDraft(stored, "owner", { ...legacy, bio: "Edited account text" }, "");
assert.throws(() => savePrivateDraft(stored, "owner", legacy, ""));
const visible = ownedDrafts("owner", stored, [legacy]);
assert.equal(visible.length, 1);
assert.equal(visible[0].origin, "account");
assert.equal(visible[0].bio, "Edited account text");
assert.deepEqual(ownedDrafts("other", stored, []), []);
assert.equal(legacy.bio, "Local text");
console.log("Passed trusted voice access, review, stale changes, announcement, withdrawal and draft isolation checks.");
