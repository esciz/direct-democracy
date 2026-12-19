import assert from "node:assert/strict";
import { GUEST_BROWSE_USER_ID } from "../lib/auth/constants";
import { canUserCommentOnPosts } from "../lib/auth/guards";
import { canUserCommentOnPostsClient } from "../lib/auth/client-guards";
import { ROLE_CAPABILITY_MATRIX } from "../lib/identity/capabilities";
import { getAllComments } from "../lib/feed/comments";
import { commentDestination, parseLocalComments, prepareComment, previewComment } from "../lib/feed/comment-policy";
import type { UserRole } from "../types/domain";

// Pure fixtures only. No action calls, sessions, database, cookie or blob writes.
const member = { id: "profile-fixture", role: "citizen" as const };
const guest = { id: GUEST_BROWSE_USER_ID, role: "citizen" as const };
const postId = "post_created_fixture";
function form(content = "A useful comment", url = "") {
  const f = new FormData();
  f.set("postId", postId);
  f.set("content", content);
  f.set("mediaUrl", url);
  f.set("returnPath", "/news/" + postId + "#comments");
  return f;
}

assert(!canUserCommentOnPosts(guest));
assert(!canUserCommentOnPostsClient({ role: guest.role, guestMode: true }));
assert(!ROLE_CAPABILITY_MATRIX.anonymous.includes("comment_publicly"));
assert(!ROLE_CAPABILITY_MATRIX.citizen.includes("vote_on_eligible_civic_questions"));
for (const [role, grants] of Object.entries(ROLE_CAPABILITY_MATRIX)) {
  if (role === "anonymous") continue;
  assert(grants.includes("comment_publicly"));
  assert(canUserCommentOnPosts({ id: member.id, role: role as UserRole }));
  assert(canUserCommentOnPostsClient({ role: role as UserRole, guestMode: false }));
}
assert.equal(prepareComment(form(), null, true, []).error, "denied");
assert.equal(prepareComment(form(), guest, true, []).error, "denied");
assert.equal(prepareComment(form(), member, false, []).error, "invalid");
const forged = form();
forged.set("userId", "other");
assert.equal(prepareComment(forged, member, true, []).error, "invalid");
assert.equal(prepareComment(form(""), member, true, []).error, "empty");
assert.equal(prepareComment(form("short"), member, true, []).error, "short");
assert.equal(prepareComment(form("x".repeat(281)), member, true, []).error, "long");
for (const url of ["javascript:alert(1)", "data:image/jpeg;base64,abc", "https://login:password@example.org/img"]) {
  assert.equal(prepareComment(form("", url), member, true, []).error, "media");
}
const old = parseLocalComments(JSON.stringify([{
  id: "old-comment", postId, userId: member.id, content: "Earlier local note", authorRole: "admin",
  mediaUrl: "javascript:alert(1)", authorName: "Spoofed name", createdAt: "2025-03-01T00:00:00.000Z",
}]));
assert.equal(old.length, 1);
assert.equal(old[0].content, "Earlier local note");
assert.equal(old[0].mediaUrl, undefined);
assert.doesNotMatch(JSON.stringify(previewComment(old[0])), /profile-fixture|userId|Spoofed|author|admin|old-comment/);
const first = prepareComment(form(), member, true, old);
assert(first.cookie);
assert.doesNotMatch(first.cookie, /profile-fixture|userId|Spoofed|admin/);
const second = prepareComment(form("", "https://example.org/image.jpg"), member, true, parseLocalComments(first.cookie));
assert(second.cookie);
const three = parseLocalComments(second.cookie);
assert.equal(three.length, 3);
assert.equal(prepareComment(form(), member, true, three).error, "limit");
assert(prepareComment(form(), { ...member, id: "another" }, true, three).cookie);
assert.equal(prepareComment(form(), member, true, [{ ...old[0], content: "x".repeat(3900) }]).error, "full");
assert.equal(commentDestination(form()), "/news/" + postId + "?comment=success");
const redirect = form();
redirect.set("returnPath", "//example.org");
assert.equal(commentDestination(redirect, "denied"), "/posts?commentError=denied");
redirect.set("returnPath", "/posts?view=discussed");
assert.equal(commentDestination(redirect), "/posts?view=discussed&comment=success");
getAllComments().then(items => {
  assert.deepEqual(items, []);
  console.log("Local comment policy, privacy, guest access, limits and safe redirects passed.");
});
