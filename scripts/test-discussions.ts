import assert from "node:assert/strict";
import { discussionStatement, publicDiscussions } from "../lib/civic/project";
import { carsonCenter as story, type NewsQuestion } from "../lib/news/featured";
import { discussionTopics, forumDestination, canRead, canReadThread, emptyBoard, ForumError, localQuestions, positions, square, updateBoard,
  type Actor, type Board } from "../lib/participation/forum";

const forum = "/discussions?communityId=carson-city";
const source = forum + "&source=%2Fevents%2Fcity-1&q=Should+we+add+a+route%3F";
assert.equal(forumDestination(source), source);
assert.equal(forumDestination(forum + "&source=https://other.invalid&q=bad"), forum);
assert.equal(forumDestination(forum + "&redirect=https://other.invalid"), forum);
assert.equal(forumDestination("//other.invalid" + forum), null);
assert.equal(forumDestination("/groups?communityId=../"), null);
assert.equal(forumDestination("/groups?communityId=reno&organization=local"), "/groups?communityId=reno&organization=local");

// Pure state transitions. These actors and directory entries exist only here.
const founder: Actor = { id: "founder", moderator: false };
const member: Actor = { id: "member", moderator: false };
const neighbor: Actor = { id: "neighbor", moderator: false };
const mod: Actor = { id: "moderator", moderator: true };
const directory = { id: "listing", name: "Directory example" };
const purpose = "Discuss routes and schedules together.";
const question = "Should buses run later on weeknights?";
type Fields = Record<string, string>;

function act(board: Board, actor: Actor | null, action: string, fields: Fields = {}, listing?: typeof directory) {
  const form = new FormData();
  form.set("action", action);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return updateBoard(board, actor, form, listing);
}

function denied(board: Board, actor: Actor | null, action: string, fields: Fields, code: string, listing?: typeof directory) {
  const before = structuredClone(board);
  assert.throws(() => act(board, actor, action, fields, listing), err => err instanceof ForumError && err.message === code);
  assert.deepEqual(board, before, "Rejected " + action + " must not mutate the board");
}

function group(board: Board, actor: Actor = founder, name = "Transit group", approval = true) {
  assert.equal(act(board, actor, "create-group", { name, purpose, approval: approval ? "on" : "" }).status, "created");
  return board.groups[0];
}

function debate(board: Board, actor: Actor, audience = "", partner = "") {
  const result = act(board, actor, "create-topic", { question, audience, partner });
  assert.equal(result.status, "started");
  assert.equal(result.topic, board.topics[0].id);
  return board.topics[0];
}

function admit(board: Board, id: string, actor = member, owner = founder) {
  assert.equal(act(board, actor, "join", { group: id }).status, "requested");
  const request = board.groups.find(g => g.id === id)!.requests.find(r => r.user === actor.id)!;
  assert.equal(act(board, owner, "approve", { group: id, request: request.id }).status, "reviewed");
}

{
  const board = emptyBoard();
  assert.equal(canReadThread(board, square, null), true);
  assert.equal(canReadThread(board, "unknown", founder), false);
  for (const action of ["create-group", "join", "leave", "approve", "decline", "create-topic", "comment",
    "flag", "remove", "hide-group", "flag-group"]) denied(board, null, action, {}, "signin");
  denied(board, founder, "create-group", { name: "a", purpose }, "invalid");
  denied(board, founder, "create-group", { name: "Group", purpose: "too short" }, "invalid");
  denied(board, founder, "create-topic", { question: "Short" }, "invalid");
  denied(board, founder, "create-topic", { question, context: "x".repeat(901) }, "invalid");
  for (const source of ["https://example.org", "//other", "/profile", "/issues/../profile", "/events/1?private=1"]) {
    denied(board, founder, "create-topic", { question, source }, "invalid");
  }
  for (const source of ["/events/meeting-123", "/issues/example:issue_2"]) {
    act(board, founder, "create-topic", { question, source });
    assert.equal(board.topics[0].source, source);
  }
  denied(board, founder, "comment", { topic: square, text: "bad\u202etext" }, "invalid");
  denied(board, founder, "comment", { topic: square, text: "x".repeat(1601) }, "invalid");
  denied(board, founder, "comment", { topic: square, text: "Test", position: "Spurious label" }, "invalid");
  denied(board, founder, "comment", { topic: "unknown", text: "Test" }, "restricted");
  assert.equal(act(board, founder, "comment", { topic: square, text: "  cafe\u0301  " }).status, "added");
  assert.equal(board.replies[0].text, "café");
  denied(board, founder, "comment", { topic: square, text: "café" }, "duplicate");
  const topic = debate(board, founder);
  assert.equal(canRead(board, topic, null), true);
  assert.equal(canReadThread(board, topic.id, neighbor), true);
  denied(board, member, "comment", { topic: topic.id, text: "Another", parent: board.replies[0].id }, "unavailable");
  for (const position of positions) {
    act(board, member, "comment", { topic: topic.id, text: "Perspective " + position, position });
    assert.equal(board.replies[0].position, position);
  }
  const parent = board.replies[0].id;
  act(board, neighbor, "comment", { topic: topic.id, parent, text: "A response" });
  assert.equal(board.replies[0].parent, parent);
  denied(board, neighbor, "remove", { topic: square, target: parent }, "unavailable");
  denied(board, neighbor, "remove", { topic: topic.id, target: parent }, "restricted");
  denied(board, member, "flag", { topic: topic.id, target: parent }, "restricted");
  denied(board, founder, "remove", { topic: topic.id, target: topic.id }, "has-replies");
  act(board, member, "remove", { topic: topic.id, target: parent });
  assert.ok(!board.replies.some(r => r.id === parent));
  act(board, mod, "remove", { topic: topic.id, target: topic.id });
  assert.equal(canReadThread(board, topic.id, member), false);
  assert.deepEqual(board.replies.map(r => r.topic), [square]);
}

{
  const board = emptyBoard();
  const closed = group(board, founder, "  Transit    group ");
  const id = closed.id;
  assert.equal(closed.name, "Transit group");
  assert.deepEqual(closed.members, [founder.id]);
  denied(board, neighbor, "create-group", { name: "TRANSIT GROUP", purpose }, "duplicate");
  denied(board, founder, "join", { group: id }, "duplicate");
  const hidden = debate(board, founder, id);
  for (const actor of [null, member, mod]) assert.equal(canReadThread(board, hidden.id, actor), false);
  assert.equal(act(board, member, "join", { group: id }).status, "requested");
  assert.equal(canRead(board, hidden, member), false);
  denied(board, member, "join", { group: id }, "duplicate");
  denied(board, member, "comment", { topic: hidden.id, text: "A request" }, "restricted");
  denied(board, member, "create-topic", { audience: id, question }, "restricted");
  const pending = { group: id, request: closed.requests[0].id };
  denied(board, member, "approve", pending, "restricted");
  denied(board, mod, "approve", pending, "restricted");
  act(board, member, "leave", { group: id });
  denied(board, founder, "approve", pending, "unavailable");
  act(board, member, "join", { group: id });
  act(board, founder, "decline", { group: id, request: closed.requests[0].id });
  assert.equal(canRead(board, hidden, member), false);
  admit(board, id);
  assert.equal(canRead(board, hidden, member), true);
  act(board, founder, "leave", { group: id });
  assert.equal(closed.author, member.id);
  assert.equal(canRead(board, hidden, founder), false);
  act(board, neighbor, "join", { group: id });
  const later = { group: id, request: closed.requests[0].id };
  denied(board, founder, "approve", later, "restricted");
  act(board, member, "decline", later);
  act(board, member, "leave", { group: id });
  denied(board, founder, "join", { group: id }, "inactive");
  assert.equal(act(board, member, "join", { group: id }).status, "joined");
}

{
  const board = emptyBoard();
  const closed = group(board);
  const input = { name: "Spoofed name", organization: directory.id, purpose, approval: "on" };
  act(board, member, "create-group", input, directory);
  const affiliated = board.groups[0];
  assert.equal(affiliated.organization, directory.id);
  assert.equal(affiliated.name, directory.name);
  assert.equal(affiliated.approval, false);
  denied(board, neighbor, "create-group", input, "duplicate", { ...directory, name: "Renamed" });
  denied(board, founder, "create-topic", { question, partner: affiliated.id }, "audience");
  denied(board, founder, "create-topic", { question, audience: closed.id, partner: closed.id }, "audience");
  denied(board, founder, "create-topic", { question, audience: closed.id, partner: "missing" }, "audience");
  const privateTopic = debate(board, founder, closed.id);
  const shared = debate(board, founder, closed.id, affiliated.id);
  assert.deepEqual(shared.groups, [closed.id, affiliated.id]);
  assert.ok(canRead(board, shared, founder) && canRead(board, shared, member));
  assert.ok(!canRead(board, shared, null) && !canRead(board, shared, neighbor));
  assert.equal(act(board, neighbor, "join", { group: affiliated.id }).status, "joined");
  assert.equal(canRead(board, shared, neighbor), true);
  assert.equal(canRead(board, privateTopic, neighbor), false);
  act(board, neighbor, "leave", { group: affiliated.id });
  assert.equal(canRead(board, shared, neighbor), false);
  act(board, neighbor, "join", { group: closed.id });
  denied(board, founder, "flag-group", { group: closed.id }, "restricted");
  denied(board, mod, "hide-group", { group: closed.id }, "restricted");
  for (let i = 0; i < 2; i++) act(board, member, "flag-group", { group: closed.id });
  assert.deepEqual(closed.flags, [member.id]);
  denied(board, founder, "hide-group", { group: closed.id }, "restricted");
  act(board, mod, "hide-group", { group: closed.id });
  assert.ok(closed.removed && !closed.members.length && !closed.requests.length && !closed.purpose);
  denied(board, founder, "join", { group: closed.id }, "unavailable");
  assert.equal(canRead(board, privateTopic, founder), false);
  assert.equal(canRead(board, privateTopic, null), false);
  assert.equal(canRead(board, shared, member), true);
  assert.equal(canRead(board, shared, founder), false);
}

{
  const board = emptyBoard();
  const closed = group(board);
  admit(board, closed.id);
  const hidden = debate(board, founder, closed.id);
  const topic = hidden.id;
  act(board, member, "comment", { topic, text: "Message for review" });
  const target = board.replies[0].id;
  denied(board, mod, "remove", { topic, target }, "restricted");
  denied(board, neighbor, "flag", { topic, target }, "restricted");
  for (let i = 0; i < 2; i++) act(board, founder, "flag", { topic, target });
  assert.deepEqual(board.replies[0].flags, [founder.id]);
  assert.equal(canReadThread(board, topic, mod), false);
  denied(board, mod, "comment", { topic, text: "Moderator reply" }, "restricted");
  // Reporting a private reply never authorizes a nonmember to delete the
  // whole thread, other replies, or unflagged content after removing it.
  act(board, founder, "comment", { topic, text: "Independent response" });
  const independent = board.replies[0].id;
  denied(board, mod, "remove", { topic, target: topic }, "restricted");
  denied(board, mod, "remove", { topic, target: independent }, "restricted");
  act(board, mod, "remove", { topic, target });
  assert.deepEqual(board.replies.map(r => r.id), [independent]);
  denied(board, mod, "remove", { topic, target: independent }, "restricted");
  act(board, member, "flag", { topic, target: topic });
  denied(board, mod, "remove", { topic, target: independent }, "restricted");
  act(board, mod, "remove", { topic, target: topic });
  assert.equal(board.replies.length, 0);
  assert.equal(board.topics.length, 0);
}

{
  const board = emptyBoard();
  for (let i = 0; i < 5; i++) group(board, founder, "Sample " + i, false);
  denied(board, founder, "create-group", { name: "More", purpose }, "limit");
  for (let i = 0; i < 10; i++) debate(board, founder);
  denied(board, founder, "create-topic", { question }, "limit");
  for (let i = 0; i < 40; i++) act(board, founder, "comment", { topic: square, text: "Sample " + i });
  act(board, founder, "remove", { topic: square, target: board.replies[0].id });
  denied(board, founder, "comment", { topic: square, text: "One more" }, "limit");
  assert.equal(act(board, member, "comment", { topic: square, text: "Different actor" }).status, "added");
}

{
  // The site question is neither a member post nor a group alert. Only real
  // replies can acquire an author, be rated, or count toward a civic résumé.
  const board = emptyBoard();
  const city = { id: story.communityId, name: story.jurisdictionName };
  const author = { ...member, publicName: "Local speaker" };
  const names = new Map([[author.id, author.publicName]]);
  const thread = story.topicId;
  const [prompt] = discussionTopics(board, city.id);
  assert.equal(prompt.id, thread);
  assert.ok(!("author" in prompt));
  assert.ok(story.question.length >= 8 && story.question.length <= 140);
  for (const side of [story.sideA, story.sideB]) assert.ok(side.length >= 2 && side.length <= 48);
  assert.equal(forumDestination(story.discussionHref), story.discussionHref);
  assert.equal(canReadThread(board, thread, null, city.id), true);
  assert.equal(canReadThread(board, thread, author, "reno"), false);
  assert.deepEqual(publicDiscussions(board, city, names), []);
  assert.equal(discussionStatement(city, author.publicName, prompt), undefined);
  const respond = (who: Actor | null, fields: Fields = {}, place: string = city.id) => {
    const form = new FormData();
    const params = { action: "comment", topic: thread, text: "A test question on monthly utility costs.",
      communityId: city.id, position: "Question", ...fields };
    for (const [key,value] of Object.entries(params)) form.set(key, value);
    return updateBoard(board, who, form, undefined, place);
  };
  assert.throws(() => respond(null), ForumError);
  assert.throws(() => respond(author, {}, "reno"), ForumError);
  assert.throws(() => respond(author, { statement: "yes" }), ForumError);
  assert.throws(() => respond(mod, { action: "remove", target: thread }), ForumError);
  assert.deepEqual(board, emptyBoard());
  assert.equal(respond(author).topic, thread);
  assert.deepEqual(board.topics, []);
  const reply = board.replies[0];
  assert.equal(reply.groupAlert, false);
  assert.equal(reply.position, "Question");
  const items = publicDiscussions(board, city, names);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "Comment");
  assert.equal(items[0].href, story.discussionHref + "#reply-" + reply.id);
  assert.equal(items[0].statement?.authorId, author.id);
  assert.equal(items[0].statement?.text, reply.text);
  assert.deepEqual(publicDiscussions(board, {id:"reno",name:"Reno"}, names), []);
  assert.deepEqual(publicDiscussions(board, city, new Map()), []);
  respond(neighbor, { parent: reply.id, text: "A test answer." });
  assert.equal(board.replies[0].parent, reply.id);
  respond(neighbor, { action: "flag", target: reply.id });
  respond(mod, { action: "remove", target: reply.id });
  assert.deepEqual(publicDiscussions(board, city, names), []);
  // A colliding stored group thread cannot be opened by editorial projection.
  const closed = group(board);
  const hidden = debate(board, founder, closed.id);
  hidden.id = thread;
  assert.equal(canReadThread(board, thread, null, city.id), false);
  assert.throws(() => respond(author), ForumError);
  assert.deepEqual(publicDiscussions(board, city, new Map([[neighbor.id,"Someone"]])), []);
}

{
  // Synthetic review snapshots are independent of the stored discussion board.
  const board = emptyBoard();
  const city = { id: story.communityId, name: story.jurisdictionName };
  const slug = "civic-news-0123456789abcdef01234567";
  const topicId = "12978461-ddae-4793-b982-ec9682a987ce";
  const published: NewsQuestion = {
    ...story, slug, topicId, question, title: "Transit proposal", context: "How would this affect your commute?",
    sideA: "Extend the schedule", sideB: "Keep the current schedule",
    sourceUrl: "https://example.invalid/transit", primaryUrl: undefined, storyHref: "/news/" + slug,
    discussionHref: forum + "&topic=" + topicId, debateHref: "/debates?communityId=carson-city&from=" + slug,
  };
  const questions = [published, story];
  const author = { ...member, publicName: "Test speaker" };
  const names = new Map([[author.id, author.publicName]]);
  assert.equal(forumDestination(published.discussionHref), published.discussionHref);
  assert.equal(forumDestination(story.debateHref), story.debateHref);
  assert.equal(forumDestination(published.debateHref + "&next=https://example.invalid"), published.debateHref);
  assert.equal(forumDestination("/debates?communityId=carson-city&from=../../admin"), null);
  assert.deepEqual(localQuestions(city.id, [published, published, { ...published, topicId: story.topicId }, story]), questions);
  assert.deepEqual(localQuestions("reno", questions), []);
  assert.deepEqual(discussionTopics(board, city.id, questions).map(t => t.id), [topicId, story.topicId]);
  assert.deepEqual(publicDiscussions(board, city, names, questions), []);

  const form = new FormData();
  for (const [key, value] of Object.entries({action: "comment", topic: topicId, text: "Bus schedules matter at night.",
    question, editorial: "true", published: "true", communityId: city.id})) form.set(key, value);
  const submit = (approved: NewsQuestion[], place: string = city.id) =>
    updateBoard(board, author, form, undefined, place, approved);
  assert.throws(() => submit([story]), ForumError);
  assert.throws(() => submit(questions, "reno"), ForumError);
  assert.deepEqual(board, emptyBoard());
  assert.equal(submit(questions).topic, topicId);
  const [reply] = board.replies;
  assert.equal(reply.groupAlert, false);
  assert.deepEqual(board.topics, []);
  const [work] = publicDiscussions(board, city, names, questions);
  assert.equal(work.title, question);
  assert.equal(work.statement?.authorId, author.id);
  assert.equal(work.statement?.href, published.discussionHref + "#reply-" + reply.id);
  // Withdrawal immediately hides prior work and rejects stale replies.
  assert.deepEqual(publicDiscussions(board, city, names, [story]), []);
  assert.equal(canReadThread(board, topicId, author, city.id, [story]), false);
  form.set("text", "A later comment after withdrawal.");
  assert.throws(() => submit([story]), ForumError);

  const hidden = debate(board, founder, group(board).id);
  hidden.id = topicId;
  assert.equal(canReadThread(board, topicId, null, city.id, questions), false);
  assert.deepEqual(publicDiscussions(board, city, names, questions), []);
  assert.throws(() => submit(questions), ForumError);
}

console.log("Local group, affiliation, discussion privacy, editorial questions, moderation and abuse-control checks passed.");
