import { randomUUID } from "node:crypto";
import { issueSubject, localIssue } from "./issue";
import { matchesTopic, topicHref, type Topic as TrackedIssue } from "../issue-tracker/topics";
import { carsonCenter, type NewsQuestion } from "../news/featured";
import type { GroupAlertState } from "../organizing/updates";
import type { Campaign } from "../organizing/campaigns";

export type Actor = { id: string; moderator: boolean; publicName?: string | null };
type Authored = { attributed?: boolean; id: string; author: string; date: string; flags: string[] };
export type Group = Authored & {
  alerts?: GroupAlertState;
  campaigns?: Campaign[];
  removed?: boolean; name: string; purpose: string; members: string[]; approval: boolean;
  requests: { id: string; user: string }[]; organization?: string;
};
export type Topic = Authored & { groupAlert?: boolean; source?: string; question: string; context: string; groups: string[] };
export const positions = ["In favor", "Against", "Another view", "Question"] as const;
export type Reply = Authored & {
  groupAlert?: boolean; topic: string; text: string; position: string; parent?: string; statement?: boolean;
};
export type Board = { recent?: { author: string; action: string; time: number }[]; groups: Group[]; topics: Topic[]; replies: Reply[] };
export const emptyBoard = (): Board => ({ groups: [], topics: [], replies: [] });
export class ForumError extends Error {}
export const square = "square";

export function validSubject(value: string, communityId?: string) {
  return /^\/(events|issues)\/[a-zA-Z0-9_:-]{1,300}$/.test(value) || Boolean(issueSubject(value, communityId));
}

export function isNewsPromptSlug(value: unknown): value is string {
  return typeof value === "string" && (value === carsonCenter.slug || /^civic-news-[a-f0-9]{24}$/.test(value));
}

// Carry a discussion link through sign-in without accepting arbitrary redirect targets.
export function forumDestination(value: string) {
  if (value === "/groups?view=mine") return value;
  const match = /^\/(groups|discussions|debates)\?(.+)$/.exec(value);
  if (!match || value.length > 3000) return null;
  const [query, anchor] = match[2].split("#");
  const params = new URLSearchParams(query);
  const communityId = params.get("communityId") ?? "";
  if (!/^[a-z0-9-]{1,90}$/.test(communityId)) return null;
  const next = new URLSearchParams({ communityId });
  const issue = localIssue(params.get("issue"), communityId);
  if (params.has("issue") && (!issue || params.getAll("issue").length !== 1 || params.getAll("communityId").length !== 1)) return null;
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  if (issue && params.has("group") && (params.getAll("group").length !== 1 || !uuid.test(params.get("group")!))) return null;
  if (match[1] === "debates" && issue) {
    if (params.has("round") || params.has("from") || params.has("group")) return null;
    next.set("issue", issue.id);
  } else if (match[1] === "debates") {
    const slug = params.get("from") ?? "";
    if (!isNewsPromptSlug(slug)) return null;
    next.set("from", slug);
  } else if (match[1] === "groups") {
    const group = params.get("group");
    if (params.get("view") === "mine") next.set("view","mine");
    if (group && uuid.test(group)) {
      next.set("group", group);
      const campaign = params.get("campaign");
      if (campaign && uuid.test(campaign)) next.set("campaign", campaign);
    }
    if (issue) next.set("issue", issue.id);
    const org = params.get("organization");
    if (org && /^[a-zA-Z0-9_:-]{1,160}$/.test(org)) next.set("organization", org);
  } else {
    const source = params.get("source");
    const topic = params.get("topic") ?? "";
    if (issue) {
      const group = params.get("group");
      if (params.has("topic") && (!uuid.test(topic) || params.getAll("topic").length !== 1)) return null;
      if (group) next.set("group", group);
      next.set("issue", issue.id);
      if (uuid.test(topic)) next.set("topic", topic);
    } else if (/^[a-f0-9-]{36}$/.test(topic)) next.set("topic", topic);
    else if (source && validSubject(source, communityId)) {
      next.set("source", source);
      if (params.get("q")) next.set("q", params.get("q")!.slice(0, 160));
    }
  }
  const section = match[1] === "groups" && issue && (anchor === "organize" || anchor === "campaigns") ? "#" + anchor : "";
  return "/" + match[1] + "?" + next.toString() + section;
}

// A question supplied by the site has no member, group membership or flags.
// Only member responses are stored. A persisted topic always takes precedence
// so a colliding members-only thread can never become public.
export type DiscussionTopic = Topic | (Pick<Topic, "id" | "date" | "groups" | "question" | "context" | "source"> & {
  editorial: NewsQuestion;
});

// Visibility is checked separately with canRead. Member text can only join
// the issue by its explicit link. News prompts come from approved stories.
export function issueDiscussion(row: DiscussionTopic, issue: TrackedIssue) {
  return "editorial" in row
    ? row.editorial.communityId === issue.communityId && matchesTopic(issue, row.editorial.title)
    : row.source === topicHref(issue);
}

// The server supplies the published list. Never infer approval from form fields,
// a URL, a saved reply, or the presence of a story in a news feed.
export function localQuestions(communityId?: string, published: readonly NewsQuestion[] = [carsonCenter]) {
  const ids = new Set([square]);
  const slugs = new Set<string>();
  return published.filter(item => {
    if (communityId !== item.communityId || ids.has(item.topicId) || slugs.has(item.slug)) return false;
    ids.add(item.topicId);
    slugs.add(item.slug);
    return true;
  });
}

export function discussionTopics(board: Board, communityId?: string, published?: readonly NewsQuestion[]): DiscussionTopic[] {
  const stored = new Set(board.topics.map(t => t.id));
  const questions = localQuestions(communityId, published).filter(item => !stored.has(item.topicId));
  return [...questions.map(item => ({
    id: item.topicId, question: item.question, context: item.context,
    date: item.publishedAt, groups: [], editorial: item,
  })), ...board.topics];
}

export function canRead(board: Board, topic: DiscussionTopic, viewer: Actor | null): boolean {
  if (!topic.groups.length) return true;
  return Boolean(viewer && board.groups.some(group =>
    !group.removed && topic.groups.includes(group.id) && group.members.includes(viewer.id)));
}

export function canReadThread(board: Board, id: string, viewer: Actor | null, communityId?: string, published?: readonly NewsQuestion[]) {
  return id === square || discussionTopics(board, communityId, published).some(t => t.id === id && canRead(board, t, viewer));
}

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ForumError(code);
}
function field(form: FormData, name: string, min: number, max: number) {
  const value = form.get(name);
  const clean = typeof value === "string" ? value.normalize("NFC").trim() : "";
  check(clean.length >= min && clean.length <= max && !/[\u0000-\u0008\u202a-\u202e]/u.test(clean), "invalid");
  return clean;
}

// A new membership starts with fresh notification preferences. A former
// organizer's private draft must never pass to the next organizer.
function join(group: Group, id: string, joined: number) {
  group.members.push(id);
  const alerts = group.alerts ??= {};
  alerts.members = [...(alerts.members ?? []).filter(m => m.id !== id), { id, joined, revision:randomUUID() }];
}
function leave(group: Group, id: string) {
  // Participation belongs to the current membership only, even in groups
  // created before alert settings existed. Rejoining must not restore consent.
  for (const campaign of group.campaigns ?? []) {
    campaign.supporters = campaign.supporters.filter(user => user !== id);
    campaign.signatures = campaign.signatures.filter(user => user !== id);
    campaign.rsvps = campaign.rsvps.filter(rsvp => rsvp.user !== id);
    if (campaign.speakers) campaign.speakers = campaign.speakers.filter(r => r.user !== id);
  }
  const alerts = group.alerts;
  if (!alerts) return;
  alerts.members = alerts.members?.filter(m => m.id !== id);
  if (group.author !== id) return;
  delete alerts.draft;
  alerts.draftRevision = randomUUID();
  alerts.keywordRevision = randomUUID();
  if (!group.members.length) delete alerts.keywords;
}

export function updateBoard(board: Board, viewer: Actor | null, form: FormData, listed?: { id: string; name: string },
  communityId?: string, published?: readonly NewsQuestion[]) {
  check(viewer?.id, "signin");
  const action = form.get("action");
  const issue = localIssue(form.get("issue"), communityId);
  if (form.has("issue")) check(issue && form.getAll("issue").length === 1, "invalid");
  const group = board.groups.find(g => g.id === form.get("group"));
  const id = viewer.id;
  const authored = () => ({ id: randomUUID(), attributed: Boolean(viewer.publicName), author: id, date: new Date().toISOString(), flags: [] as string[] });
  const now = Date.now();
  let recent = board.recent;
  const limited = (threshold: number) => {
    const window = (board.recent ?? []).filter(row => row.time > now - 3600000);
    if (window.filter(row => row.author === id && row.action === action).length >= threshold) return true;
    recent = [...window, { author: id, action: String(action), time: now }];
    return false;
  };
  const result = (status: string, topic?: string) => {
    if (recent) board.recent = recent;
    return { status, topic };
  };

  if (action === "create-group") {
    check(!limited(5), "limit");
    const name = listed?.name ?? field(form, "name", 3, 90).replace(/\s+/g, " ");
    const purpose = field(form, "purpose", 12, 400);
    check(!board.groups.some(g => g.name.toLowerCase() === name.toLowerCase() ||
      (listed && listed.id === g.organization)), "duplicate");
    board.groups.unshift({ ...authored(), name, purpose, members: [id], requests: [],
      approval: !listed && form.get("approval") === "on", organization: listed?.id });
    return result("created");
  }

  if (action === "flag-group" || action === "hide-group") {
    check(group && !group.removed, "unavailable");
    if (action === "flag-group") {
      check(group.author !== id, "restricted");
      if (!group.flags.includes(id)) group.flags.push(id);
      return result("flagged");
    }
    check(viewer.moderator && group.flags.length, "restricted");
    group.name = "Removed group";
    group.purpose = "";
    group.removed = true;
    delete group.alerts;
    delete group.campaigns;
    delete group.organization;
    group.members = [];
    group.requests = [];
    return result("removed");
  }
  if (action === "join" || action === "leave") {
    check(group && !group.removed, "unavailable");
    if (action === "leave") {
      group.members = group.members.filter(member => member !== id);
      group.requests = group.requests.filter(req => req.user !== id);
      leave(group,id);
      // Never strand a private group or make a past founder its permanent gatekeeper.
      if (group.author === id && group.members.length) group.author = group.members[0];
      return result("left");
    }
    check(!group.members.includes(id) && !group.requests.some(r => r.user === id), "duplicate");
    if (group.approval && group.author !== id) {
      check(group.members.length, "inactive");
      group.requests.push({ id: randomUUID(), user: id });
      return result("requested");
    }
    if (!group.members.length) group.author = id;
    join(group,id,now);
    return result("joined");
  }

  if (action === "approve" || action === "decline") {
    check(group && group.author === id && group.members.includes(id), "restricted");
    const request = group.requests.find(r => r.id === form.get("request"));
    check(request, "unavailable");
    group.requests = group.requests.filter(req => req.id !== request.id);
    if (action === "approve") join(group,request.user,now);
    return result("reviewed");
  }

  if (action === "create-topic") {
    check(!limited(10), "limit");
    const question = field(form, "question", 8, 160);
    const context = field(form, "context", 0, 900);
    const first = field(form, "audience", 0, 64);
    const second = field(form, "partner", 0, 64);
    check(!second || (first && first !== second), "audience");
    if (first) check(board.groups.some(g => !g.removed && g.id === first && g.members.includes(id)), "restricted");
    if (second) check(board.groups.some(g => !g.removed && g.id === second && g.members.length), "audience");
    const source = field(form, "source", 0, 320);
    check(form.getAll("source").length <= 1 && (!source || validSubject(source, communityId)), "invalid");
    if (issue) {
      check(source === topicHref(issue), "invalid");
      if (form.has("group")) check(group && !group.removed && first === group.id && !second, "restricted");
    }
    const topic = { ...authored(), groupAlert: Boolean(first), question, context, source: source || undefined, groups: [first, second].filter(Boolean) };
    board.topics.unshift(topic);
    return result("started", topic.id);
  }

  const thread = field(form, "topic", 1, 64);
  const topic = board.topics.find(t => t.id === thread);
  if (issue) {
    const linked = topic ?? discussionTopics(board, communityId, published).find(row => row.id === thread);
    check(linked && issueDiscussion(linked, issue), "restricted");
    if (form.has("group")) check(group && !group.removed && group.members.includes(id) && linked.groups.includes(group.id), "restricted");
  }
  const reply = board.replies.find(r => r.id === form.get("target") && r.topic === thread);
  const flagged = Boolean(reply?.flags.length || (form.get("target") === thread && topic?.flags.length));
  check(canReadThread(board, thread, viewer, communityId, published) || (viewer.moderator && flagged && action === "remove"), "restricted");
  if (action === "comment") {
    check(!limited(40), "limit");
    const position = field(form, "position", 0, 25);
    check(!position || positions.some(p => p === position), "invalid");
    const parent = field(form, "parent", 0, 64);
    check(!parent || board.replies.some(r => r.id === parent && r.topic === thread), "unavailable");
    const statement = form.get("statement") === "yes";
    if (statement) check(viewer.publicName && thread === square && !parent, "restricted");
    const text = field(form, "text", statement ? 12 : 2, statement ? 600 : 1600);
    check(!board.replies.some(r => r.author === id && r.topic === thread && r.text === text), "duplicate");
    board.replies.unshift({ ...authored(), groupAlert:Boolean(topic?.groups.length), topic: thread, position, text, statement, parent: parent || undefined });
    return result("added", thread);
  }
  const target = reply ?? (form.get("target") === thread ? topic : null);
  check(target, "unavailable");
  if (action === "flag") {
    check(target.author !== id, "restricted");
    if (!target.flags.includes(id)) target.flags.push(id);
    return result("flagged", thread);
  }
  check(action === "remove" && (target.author === id || viewer.moderator), "restricted");
  if (reply) {
    board.replies = board.replies.filter(r => r.id !== reply.id);
    return result("removed", thread);
  }
  check(viewer.moderator || !board.replies.some(r => r.topic === thread && r.author !== id), "has-replies");
  board.replies = board.replies.filter(r => r.topic !== thread);
  board.topics = board.topics.filter(t => t.id !== thread);
  return result("removed");
}
