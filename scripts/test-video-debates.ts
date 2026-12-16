import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { examples } from "../lib/debates/video/examples";
import { applyRoundChange, emptyBoard, feedFor, RoundError, videoExtension, type Viewer } from "../lib/debates/video/rounds";

const board = emptyBoard();
const viewer = { id: "viewer-id", name: "Audience", trusted: false, moderator: false };
const leo = { ...viewer, id: "first-id", name: "First speaker", trusted: true };
const maya = { ...viewer, id: "second-id", name: "Second speaker", trusted: true };
const guest = () => feedFor(board, examples, null);
const fields = { transcript: "Full text of this response.", question: "How can we improve transit?", position: "Add routes", counterpoint: "Run later" };
let counter = 0;
function act(user: Viewer, action: string, roundId: string, extra: Record<string, string> = {}) {
  const data = new FormData();
  Object.entries({ action, roundId, ...fields, ...extra }).forEach(([k, v]) => data.set(k, v));
  return applyRoundChange(board, examples, user, data, "r" + ++counter, "example.mp4");
}
for (const example of examples) {
  for (const clip of Object.values(example.clips)) {
    assert.equal(videoExtension(readFileSync("public" + clip.src)), "mp4");
    assert.ok(clip.transcript && clip.poster && readFileSync("public" + clip.poster).length);
  }
}
assert.throws(() => videoExtension(Buffer.from("<html>invalid</html>")), RoundError);
assert.throws(() => act(viewer, "start", ""), RoundError);
assert.throws(() => act(leo, "start", "", { source: "javascript:alert(1)" }), RoundError);
assert.throws(() => act(leo, "reply", examples[0].id), RoundError);
const first = act(leo, "start", "");
assert.throws(() => act(viewer, "pick", first, { side: "a" }), RoundError);
assert.throws(() => act(leo, "reply", first), RoundError);
assert.throws(() => act(viewer, "reply", first), RoundError);
act(maya, "reply", first);
assert.throws(() => act(maya, "reply", first), RoundError);
assert.throws(() => act(maya, "pick", first, { side: "a" }), RoundError);
assert.throws(() => act(viewer, "pick", "missing", { side: "b" }), RoundError);
act(viewer, "pick", first, { side: "a" });
act(viewer, "pick", first, { side: "b" });
assert.equal(guest()[0].counts, null);
assert.deepEqual(feedFor(board, examples, viewer)[0].counts, { a: 0, b: 1 });
const second = act(maya, "continue", first);
assert.throws(() => act(leo, "continue", first), RoundError);
assert.throws(() => act({ ...leo, id: "third" }, "reply", second), RoundError);
act(leo, "reply", second);
act(viewer, "pick", second, { side: "a" });
assert.equal(board.picks.length, 2);
assert.equal(guest()[0].clips.a?.speaker, leo.name);
assert.equal(guest()[0].clips.b?.speaker, maya.name);
assert.throws(() => act(viewer, "comment", first, { comment: "   " }), RoundError);
act(viewer, "comment", first, { comment: "Test text" });
act(viewer, "comment", first, { comment: "Revised test text" });
assert.equal(guest()[0].comments.length, 0);
assert.equal(guest()[1].comments.length, 1);
const commentId = guest()[1].comments[0].id;
act(leo, "remove-comment", first, { commentId });
assert.equal(guest()[1].comments.length, 1);
assert.ok(!JSON.stringify(guest()).includes("-id"));
act(viewer, "remove-comment", first, { commentId });
assert.equal(guest()[1].comments.length, 0);
console.log("Video debate examples, permissions, side locks, responses, scoring, comments and privacy passed.");
