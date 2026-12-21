import { createHash, randomUUID } from "node:crypto";
import { civicEventDay } from "../events/lifecycle";
import { canRead, ForumError, type Actor, type Board, type Group } from "../participation/forum";
import {agendaToken} from "../issue-tracker/agenda-token";
import {topicById} from "../issue-tracker/topics";
import type { CampaignRecords } from "./campaign-records";
import type { CivicSource } from "./sources";

export const kinds = ["news", "decision", "event", "vote", "petition", "discussion", "campaign"] as const;
export type UpdateKind = typeof kinds[number];
export const labels: Record<UpdateKind, string> = {
  news: "News", decision: "Decisions", event: "Events", vote: "Votes",
  petition: "Petitions", discussion: "Discussions", campaign:"Campaigns",
};

type Text = {
  kind: Exclude<UpdateKind, "discussion" | "campaign">; title: string; body: string;
  source: string; fingerprint?: string;
};
type Notice = Text & { id: string; author: string; date: string; flags: string[] };
type Preferences = {
  id: string; joined?: number; revision: string; enabled?: UpdateKind[]; muted?: boolean; read?: string[];
};
export type GroupAlertState = {
  members?: Preferences[];
  draft?: Text & { author: string };
  draftRevision?: string;
  posts?: Notice[];
  keywords?: string[];
  keywordRevision?: string;
};

type Link = { sourceTitle?: string; href?: string; sourceDate?: string };
export type GroupUpdate = Link & {
  id: string; kind: UpdateKind; title: string; body: string; date: string; issueId?:string;
  origin: "organizer" | "discussion" | "automatic" | "campaign" | "record";
  read: boolean; notify: boolean; canRemove: boolean; canFlag: boolean; flagged: boolean;
};
export type GroupView = {
  owner: boolean; enabled: UpdateKind[]; muted: boolean; revision: string;
  draftRevision: string;
  draft?: Omit<Text, "fingerprint"> & Link & { revision: string; stale: boolean };
  keywords: string[]; keywordRevision: string;
  updates: GroupUpdate[]; unread: number;
};

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ForumError(code);
}
function text(form: FormData, name: string, min: number, max: number) {
  const value = form.get(name) ?? "";
  check(typeof value === "string", "invalid");
  const clean = value.normalize("NFC").trim();
  check(clean.length >= min && clean.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(clean.replaceAll("\r\n","\n")), "invalid");
  return clean;
}
const fingerprint = (s: CivicSource) => createHash("sha256")
  .update(JSON.stringify([s.id, s.kind, s.title, s.detail, s.href, s.date])).digest("hex");

// Only canonical internal destinations from the community's current public
// source reader. Never accept a URL, source title or date from a hidden input.
const destinations = {
  event: /^\/events\/[a-zA-Z0-9_:-]{1,300}$/,
  decision: /^\/(?:events|decisions)\/[a-zA-Z0-9_:-]{1,300}$/,
  petition: /^\/petitions\/[a-zA-Z0-9_:-]{1,210}$/,
  vote: /^\/voting\?question=[a-zA-Z0-9_:-]{1,160}$/,
  news: /^\/news\/[a-zA-Z0-9_:-]{1,210}$/,
};
function sourceIndex(sources: readonly CivicSource[], today: string) {
  const index = new Map<string, CivicSource | null>();
  for (const s of sources) {
    if (!Object.hasOwn(destinations, s.kind) || !destinations[s.kind].test(s.href) ||
      !/^[\w:-]{1,160}$/.test(s.id) || !s.title.trim() || civicEventDay(s.date) !== s.date ||
      (s.kind === "event" ? s.date < today : s.date > today)) continue;
    index.set(s.id, index.has(s.id) ? null : s);
  }
  return index;
}
function linked(entry: Text, index: ReturnType<typeof sourceIndex>): Link {
  const s = index.get(entry.source);
  if (!s || s.kind !== entry.kind || entry.fingerprint !== fingerprint(s)) return {};
  return { sourceTitle: s.title, href: s.href, sourceDate: s.date };
}
export function needsSources(group: Group): boolean {
  const a = group.alerts;
  return !group.removed && Boolean(a?.keywords?.length || a?.draft?.source || a?.posts?.some(p => p.source));
}

function normalize(s: string) {
  return s.toLocaleLowerCase("en-US").normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function matches(group: Group, index: ReturnType<typeof sourceIndex>, today: string) {
  const words = group.alerts?.keywords?.map(k => " " + normalize(k) + " ");
  if (!words?.length) return [];
  const used = new Set(group.alerts?.posts?.flatMap(p => p.fingerprint ? [p.fingerprint] : []));
  const next: CivicSource[] = [], recent: CivicSource[] = [];
  for (const s of index.values()) {
    if (!s || Math.abs(Date.parse(s.date) - Date.parse(today)) > 30 * 86400000 || used.has(fingerprint(s))) continue;
    const value = " " + normalize(s.title + " " + s.detail) + " ";
    if (words.some(word => value.includes(word))) (s.kind === "event" ? next : recent).push(s);
  }
  next.sort((a,b) => a.date.localeCompare(b.date));
  recent.sort((a,b) => b.date.localeCompare(a.date));
  return [...next.slice(0,10), ...recent.slice(0,10)];
}

type Item = Omit<GroupUpdate, "read" | "notify" | "canRemove" | "canFlag" | "flagged">;
function discussions(board: Board, group: Group, member: Actor, communityId: string) {
  const topics = new Map(board.topics.filter(t => t.groups.includes(group.id) && canRead(board,t,member))
    .map(t => [t.id,t]));
  const url = "/discussions?communityId=" + encodeURIComponent(communityId) + "&topic=";
  const entries = [...topics.values()].slice(0,40).map(topic => ({
    id: "topic-" + topic.id, date: topic.date, title:topic.question, body:topic.context,
    href:url + encodeURIComponent(topic.id), author:topic.author, active:topic.groupAlert,
  }));
  let n = 0;
  for (const reply of board.replies) {
    const topic = topics.get(reply.topic);
    if (!topic) continue;
    entries.push({
      id: "reply-" + reply.id, date:reply.date, title:"Reply · " + topic.question, body:reply.text,
      href:url + encodeURIComponent(topic.id) + "#reply-" + encodeURIComponent(reply.id),
      author:reply.author, active:reply.groupAlert,
    });
    if (++n === 40) break;
  }
  return entries.sort((a,b) => b.date.localeCompare(a.date)).slice(0,40);
}

// A pure, per-viewer projection. Never pass the private board or the membership
// ledger to a client. Source removal, withdrawals and membership changes are live.
export function groupUpdates(board: Board, viewer: Actor | null, groupId: string, communityId: string,
  sources: readonly CivicSource[] = [], now = Date.now(), records?: CampaignRecords): GroupView | null {
  const group = board.groups.find(g => g.id === groupId);
  if (!viewer?.id || !group || group.removed || !group.members.includes(viewer.id)) return null;
  const owner = group.author === viewer.id;
  const a = group.alerts;
  const member = a?.members?.find(m => m.id === viewer.id);
  const muted = Boolean(member?.muted);
  const enabled = [...(member?.enabled ?? kinds)];
  const seen = new Set(member?.read);
  const updates: GroupUpdate[] = [];
  const today = civicEventDay(new Date(now))!;
  const index = sourceIndex(sources,today);
  function add(item: Item, own = false, legacy = false, flags: string[] = []) {
    const manual = item.origin === "organizer";
    // A record can arrive after membership even if the source date or
    // original meeting link predates it. Only authored items use join time.
    const before = item.origin !== "automatic" && item.origin !== "record" && Date.parse(item.date) < (member?.joined ?? 0);
    const notify = !muted && enabled.includes(item.kind) && !own && !legacy && !before;
    updates.push({ ...item, read: !notify || seen.has(item.id), notify,
      canRemove: manual && owner, canFlag: manual && !own && !flags.includes(viewer!.id),
      flagged: flags.includes(viewer!.id) });
  }
  // Current agenda items only. A campaign cannot introduce a meeting URL,
  // infer a decision or reveal who plans to speak. Multiple campaigns on
  // the same issue share one read receipt for each listing.
  const agenda=new Map<string,Item>();
  for (const campaign of group.campaigns??[]) {
    if(!campaign.issueId || campaign.closedAt || (campaign.deadline && campaign.deadline<today))continue;
    const topic=topicById(campaign.issueId);
    if(!topic || topic.communityId!==communityId)continue;
    for(const row of records?.upcomingForIssue?.(topic.id)??[]){
      if(row.kind!=="upcoming" || row.day<today || civicEventDay(row.day)!==row.day)continue;
      const id="issue-agenda-"+agendaToken(topic.id,row);
      agenda.set(id,{id,kind:"event",date:row.day+"T12:00:00.000Z",origin:"record",
        issueId:topic.id,title:row.title,body:topic.title+" · "+row.detail,href:row.href});
    }
  }
  for(const item of [...agenda.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(0,20))add(item);
  // One item for the latest organizer milestone. Member actions never
  // change this revision or expose who supported, signed or planned to go.
  for (const c of group.campaigns ?? []) {
    const href = "/groups?" + new URLSearchParams({ communityId, group:group.id, campaign:c.id });
    const base = { kind:"campaign" as const, href, title:c.title };
    const event = c.meeting && records?.resolve({started:c.date, event:c.meeting, eventDate:c.meetingDate});
    const message = c.date === c.updatedAt ? c.goal :
      c.closedAt === c.updatedAt ? "The organizer closed this campaign. Review the timeline." :
      c.outcome?.date === c.updatedAt ? "The organizer added an assessment. Compare it with the public record." :
      c.meetingUpdatedAt === c.updatedAt ? "The meeting plan changed. Check the details before you attend." :
      "The organizer updated this campaign. Check the latest timeline.";
    add({ ...base, id:"campaign-"+c.id+"-"+c.revision, date:c.updatedAt,
      body:message, origin:"campaign" }, c.updatedBy === viewer.id);
    if (!event) continue;
    if (event.changed && event.event && event.upcoming && !c.closedAt) {
      add({ ...base, id:"rescheduled-"+c.id+"-"+event.event.date, date:event.event.date+"T12:00:00.000Z",
        body:"The public meeting date changed to "+event.event.date+". Review your RSVP and any plan to speak.", origin:"record" });
    }
    if (event.matches.length) {
      const ids = event.matches.map(row=>row.id).sort();
      const day = event.matches.map(row=>row.date).sort().at(-1)!;
      const key = createHash("sha256").update(JSON.stringify(ids)).digest("hex");
      add({ ...base, id:"decisions-"+c.id+"-"+key, date:day+"T12:00:00.000Z", origin:"record",
        body:"Named votes are available for the linked meeting. Check which decisions relate to the campaign goal." });
    }
  }
  for (const p of a?.posts ?? []) {
    add({ id:p.id, kind:p.kind, title:p.title, body:p.body, date:p.date,
      origin:"organizer", ...linked(p,index) }, p.author === viewer.id, false, p.flags);
  }
  for (const {author, active, ...item} of discussions(board, group, viewer, communityId)) {
    // The explicit marker prevents pre-feature topics and replies creating a
    // backlog on deployment. Members can still read the existing discussion.
    add({ ...item, kind:"discussion", origin:"discussion" }, author === viewer.id, !active);
  }
  for (const s of matches(group,index,today)) {
    add({ id:"auto-" + fingerprint(s), kind:s.kind, title:s.title, body:s.detail, date:s.date + "T12:00:00.000Z",
      sourceTitle:s.title, href:s.href, sourceDate:s.date, origin:"automatic" });
  }
  updates.sort((x,y) => {
    if(Boolean(x.issueId)!==Boolean(y.issueId))return x.issueId?-1:1;
    if(x.issueId && y.issueId)return x.date.localeCompare(y.date);
    const future = (row: GroupUpdate) => row.origin === "automatic" && row.kind === "event";
    if (future(x) && future(y)) return x.date.localeCompare(y.date);
    if (future(x) !== future(y)) return future(x) ? 1 : -1;
    return y.date.localeCompare(x.date);
  });
  const draftRevision = owner ? a?.draftRevision ?? "" : "";
  const value = owner && a?.draft?.author === viewer.id ? a.draft : undefined;
  let draft:GroupView["draft"];
  if (value) {
    const {title,body,kind,source} = value;
    const link = linked(value,index);
    draft = {title,body,kind,source,revision:draftRevision, ...link, stale:Boolean(source && !link.href)};
  }
  return {
    owner, muted, enabled, revision:member?.revision ?? "", draftRevision, draft,
    keywords:[...(a?.keywords ?? [])], keywordRevision:owner ? a?.keywordRevision ?? "" : "",
    updates, unread:updates.filter(u => !u.read).length,
  };
}

export function flaggedUpdates(board: Board, viewer: Actor | null) {
  if (!viewer?.id || !viewer.moderator) return [];
  return board.groups.flatMap(g => g.removed ? [] : (g.alerts?.posts ?? []).flatMap(p =>
    p.flags.length && p.author !== viewer.id ?
      [{ group:g.id, name:g.name, id:p.id, title:p.title, body:p.body, date:p.date }] : []));
}

// Called only inside changeCollection against the current authenticated board.
// Validate first, then mutate. This never sends messages or enqueues delivery.
export function applyGroupUpdate(board: Board, viewer: Actor | null, form: FormData, communityId: string,
  sources: readonly CivicSource[] = [], now = Date.now(), records?: CampaignRecords): { status: string } {
  check(viewer?.id, "signin");
  const action = form.get("action");
  const group = board.groups.find(g => g.id === form.get("group"));
  check(group && !group.removed, "unavailable");
  const id = viewer.id;
  const a = group.alerts ?? {};
  const posts = a.posts ?? [];
  const allowed = group.members.includes(id);
  const owner = allowed && group.author === id;
  const date = new Date(now).toISOString();
  const revision = form.get("revision");
  const limited = (max: number) => {
    const rows = (board.recent ?? []).filter(r => now - r.time < 3600000);
    check(rows.filter(r => r.author === id && r.action === action).length < max, "limit");
    board.recent = [...rows,{author:id, action:String(action), time:now}];
  };
  const finish = (status:string) => {
    group.alerts = a;
    return { status };
  };
  if (action === "remove") {
    // A report does not grant access to the rest of the group.
    check(viewer.moderator, "restricted");
    const row = posts.find(p => p.id === form.get("target") && p.flags.length && p.author !== id);
    check(row, "restricted");
    a.posts = posts.filter(p => p !== row);
    return finish("removed");
  }
  check(allowed, "restricted");
  if (action === "flag" || action === "withdraw") {
    const row = posts.find(p => p.id === form.get("target"));
    check(row, "unavailable");
    if (action === "flag") {
      check(row.author !== id, "restricted");
      if (!row.flags.includes(id)) row.flags.push(id);
      return finish("flagged");
    }
    check(owner, "restricted");
    a.posts = posts.filter(p => p !== row);
    return finish("withdrawn");
  }
  if (action === "preferences" || action === "read" || action === "read-all") {
    const member = a.members?.find(m => m.id === id) ?? { id, revision:"" };
    const next = { ...member };
    if (action === "preferences") {
      check(revision === member.revision, "stale");
      const choices = form.getAll("enabled");
      check(choices.length <= kinds.length && choices.every(k => kinds.some(kind => kind === k)), "invalid");
      next.enabled = kinds.filter(k => choices.includes(k));
      const mute = form.get("muted");
      check(mute === null || mute === "on" || mute === "true", "invalid");
      next.muted = Boolean(mute);
      next.revision = randomUUID();
    } else {
      const ids = form.getAll("target");
      check(ids.length >= 1 && ids.length <= (action === "read" ? 1 : 300) && new Set(ids).size === ids.length, "invalid");
      const view = groupUpdates(board,viewer,group.id,communityId,sources,now,records)!;
      const current = new Set(view.updates.map(u => u.id));
      const read = new Set(next.read ?? []);
      for (const key of ids) {
        check(typeof key === "string" && current.has(key), "stale");
        read.add(key);
      }
      // Preserve all current receipts, even across source rotation or outages.
      const active = [...read].filter(k => current.has(k));
      const inactive = [...read].filter(k => !current.has(k));
      next.read = [...inactive.slice(-120), ...active];
    }
    a.members = [...(a.members ?? []).filter(m => m.id !== id), next];
    return finish(action === "preferences" ? "preferences" : "read");
  }

  check(owner, "restricted");
  if (action === "keywords") {
    check(revision === (a.keywordRevision ?? ""), "stale");
    const terms = text(form,"keywords",0,250).split(",").map(k => k.trim().replace(/\s+/g," ")).filter(Boolean);
    check(terms.length <= 5 && terms.every(t => t.length <= 45 && normalize(t).length >= 3), "invalid");
    check(new Set(terms.map(normalize)).size === terms.length, "duplicate");
    limited(10);
    a.keywords = terms;
    a.keywordRevision = randomUUID();
    return finish("keywords");
  }

  check(action === "draft" || action === "publish" || action === "discard", "invalid");
  check(revision === (a.draftRevision ?? ""), "stale");
  const index = sourceIndex(sources,civicEventDay(date)!);
  if (action === "draft") {
    const kind = kinds.find(k => k === form.get("kind"));
    check(kind && kind !== "discussion" && kind !== "campaign", "invalid");
    const title = text(form,"title",3,120).replace(/\s+/g," ");
    check(title.length >= 3, "invalid");
    const body = text(form,"body",8,1000);
    const source = text(form,"source",0,160);
    const item = index.get(source);
    if (source) check(item && item.kind === kind, "unavailable");
    limited(30);
    a.draft = { author:id, title, body, kind, source, fingerprint:item ? fingerprint(item) : undefined };
    a.draftRevision = randomUUID();
    return finish("drafted");
  }
  // Publication uses only the private revision the organizer previewed.
  // A new or changed record requires a fresh selection and preview.
  const draft = a.draft;
  check(draft && draft.author === id && revision, "stale");
  if (action === "publish") {
    check(!draft.source || linked(draft,index).href, "stale");
    check(!posts.some(p => p.kind === draft.kind && p.title === draft.title && p.body === draft.body &&
      p.source === draft.source && p.fingerprint === draft.fingerprint), "duplicate");
    check(posts.length < 60, "limit");
    limited(6);
    a.posts = [{ ...draft, id:randomUUID(), date, flags:[] }, ...posts];
  }
  delete a.draft;
  a.draftRevision = randomUUID();
  return finish(action === "publish" ? "published" : "discarded");
}
