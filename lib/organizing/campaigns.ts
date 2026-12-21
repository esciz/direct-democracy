import { createHash, randomUUID } from "node:crypto";
import { localIssue } from "../participation/issue";
import { civicEventDay } from "../events/lifecycle";
import { ForumError, type Actor, type Board, type Group } from "../participation/forum";
import type { CampaignEvidence, CampaignRecords } from "./campaign-records";

export const assessments = ["met", "partial", "unmet", "unclear"] as const;
export type CampaignAssessment = typeof assessments[number];
type Outcome = { decision: string; assessment: CampaignAssessment; note: string; date: string };

// The request, signature text and target are immutable once members can act.
type Summary = {
  id: string; title: string; goal: string; date: string; target: number;
  issueId?: string; deadline?: string; petition?: string; meeting?: string; meetingDate?: string;
  meetingUpdatedAt?: string; outcome?: Outcome; closedAt?: string; revision: string;
};
export type Campaign = Summary & {
  author: string; updatedBy: string; updatedAt: string; flags: string[];
  speakers?: { user: string; date: string }[];
  supporters: string[]; signatures: string[]; rsvps: { user: string; date: string }[];
};

export type CampaignView = Summary & {
  owner: boolean; active: boolean; evidence: CampaignEvidence;
  supporters: number; signatures: number; attending: number;
  supporting: boolean; signed: boolean; going: boolean; needsConfirmation: boolean;
  volunteers: number; speaking: boolean; reconfirmSpeaking: boolean;
  canRsvp: boolean; canFlag: boolean; flagged: boolean;
};

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ForumError(code);
}

function field(form: FormData, name: string, min: number, max: number) {
  const values = form.getAll(name);
  const value = values[0] ?? "";
  check(values.length <= 1 && typeof value === "string", "invalid");
  const clean = value.normalize("NFC").replaceAll("\r\n", "\n").trim();
  check(clean.length >= min && clean.length <= max &&
    !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(clean), "invalid");
  return clean;
}

const active = (c: Campaign, day: string) => !c.closedAt && (!c.deadline || c.deadline >= day);

// A browser tab can outlive a login or a membership. Bind its form to the
// current actor and join generation without exposing the roster or changing
// the shared milestone ID. Authorization still comes from the current board.
function formRevision(group: Group, user: string, campaign: Campaign) {
  const membership = group.alerts?.members?.find(m => m.id === user);
  return createHash("sha256").update(JSON.stringify([
    group.id, campaign.id, campaign.revision, user, membership?.joined, membership?.revision,
  ])).digest("hex");
}

function resolve(c: Campaign, records?: CampaignRecords): CampaignEvidence {
  if (!records) return { event: null, decision: null, matches: [], choices: [], upcoming: false, changed: false };
  return records.resolve({ started: c.date, event: c.meeting, eventDate: c.meetingDate, decision: c.outcome?.decision });
}

// Only aggregate commitments and the requesting member's own choices leave
// the board. An RSVP is for one date, never proof that someone attended.
export function campaignViews(board: Board, viewer: Actor | null, groupId: string,
  records?: CampaignRecords, now = Date.now()): CampaignView[] {
  const group = board.groups.find(g => g.id === groupId && !g.removed);
  if (!viewer?.id || !group?.members.includes(viewer.id)) return [];
  const today = civicEventDay(new Date(now))!;
  const members = new Set(group.members);
  const count = (ids: string[]) => ids.filter(id => members.has(id)).length;
  return (group.campaigns ?? []).map(c => {
    const evidence = resolve(c, records);
    const date = evidence.event?.date;
    const open = active(c, today);
    const rsvp = c.rsvps.find(r => r.user === viewer.id);
    const speakers = c.speakers ?? [];
    const speaker = speakers.find(r => r.user === viewer.id);
    const flagged = c.flags.includes(viewer.id);
    return {
      id: c.id, title: c.title, date: c.date, goal: c.goal, target: c.target, deadline: c.deadline,
      issueId: c.issueId, petition: c.petition, revision: formRevision(group, viewer.id, c), meeting: c.meeting, meetingDate: c.meetingDate,
      meetingUpdatedAt: c.meetingUpdatedAt, closedAt: c.closedAt, outcome: c.outcome, evidence,
      active: open, owner: group.author === viewer.id,
      supporters: count(c.supporters), signatures: count(c.signatures),
      attending: c.rsvps.filter(r => r.date === date && members.has(r.user)).length,
      supporting: c.supporters.includes(viewer.id), signed: c.signatures.includes(viewer.id),
      going: !!rsvp && rsvp.date === date, needsConfirmation: !!rsvp && rsvp.date !== date,
      volunteers: speakers.filter(r => r.date === date && members.has(r.user)).length,
      speaking: !!speaker && speaker.date === date, reconfirmSpeaking: !!speaker && speaker.date !== date,
      canRsvp: open && evidence.upcoming && !!date && date >= today,
      canFlag: !flagged && (c.author !== viewer.id || c.updatedBy !== viewer.id), flagged,
    };
  });
}

function reviewable(c: Campaign, moderator: string) {
  return c.flags.length > 0 && c.author !== moderator && c.updatedBy !== moderator;
}

export function flaggedCampaigns(board: Board, viewer: Actor | null) {
  if (!viewer?.id || !viewer.moderator) return [];
  return board.groups.flatMap(g => g.removed ? [] : (g.campaigns ?? []).flatMap(c =>
    reviewable(c, viewer.id) ? [{
      group: g.id, name: g.name, id: c.id, revision: formRevision(g, viewer.id, c), title: c.title,
      goal: c.goal, petition: c.petition, note: c.outcome?.note,
    }] : []));
}

function meetingChoice(form: FormData, records: CampaignRecords | undefined, today: string) {
  const selected = field(form, "meeting", 0, 160);
  if (!selected) return;
  const events = records?.events.filter(e => e.id === selected && e.kind === "event") ?? [];
  const event = events[0];
  check(events.length === 1 && civicEventDay(event.date) === event.date && event.date >= today, "unavailable");
  const date = field(form, "meetingDate", 0, 10);
  check(!date || date === event.date, "stale");
  return event;
}

function throttle(board: Board, author: string, action: string, limit: number, time: number) {
  const recent = (board.recent ?? []).filter(row => time - row.time < 3_600_000);
  check(recent.filter(r => r.author === author && r.action === action).length < limit, "limit");
  board.recent = [...recent, { author, action, time }];
}

// Called inside the forum's compare-and-swap write with the current account,
// current board and the community's server-resolved public record index.
export function applyCampaign(board: Board, viewer: Actor | null, form: FormData,
  records?: CampaignRecords, now = Date.now(), communityId?: string): { status: string; campaign: string } {
  check(viewer?.id, "signin");
  const user = viewer.id;
  const action = field(form, "action", 1, 32);
  const groupId = field(form, "group", 1, 64);
  const group = board.groups.find(g => !g.removed && g.id === groupId);
  check(group, "unavailable");
  const member = group.members.includes(user);
  const owner = member && group.author === user;
  check(member || (viewer.moderator && action === "remove"), "restricted");
  const campaigns = group.campaigns ?? [];
  const date = new Date(now).toISOString();
  const today = civicEventDay(date)!;
  if (action === "create") {
    check(owner, "restricted");
    const issueId = field(form, "issue", 0, 100);
    check(!issueId || localIssue(issueId, communityId), "invalid");
    const title = field(form, "title", 3, 120).replace(/\s+/g, " ");
    const goal = field(form, "goal", 12, 600);
    const target = field(form, "target", 1, 7);
    const deadline = field(form, "deadline", 0, 10);
    const petition = field(form, "petition", 0, 1200);
    check(title.length >= 3 && /^[1-9]\d*$/.test(target) && Number(target) <= 1_000_000, "invalid");
    check(!petition || petition.length >= 12, "invalid");
    check(!deadline || (civicEventDay(deadline) === deadline && deadline >= today), "invalid");
    check(!campaigns.some(c => active(c, today) && c.title.toLowerCase() === title.toLowerCase()), "duplicate");
    check(campaigns.length < 60 && campaigns.filter(c => active(c, today)).length < 12, "limit");
    const meeting = meetingChoice(form, records, today);
    throttle(board, user, "campaign-create", 6, now);
    const campaign: Campaign = {
      id: randomUUID(), author: user, date, revision: randomUUID(), updatedAt: date, updatedBy: user,
      issueId: issueId || undefined, title, goal, target: Number(target), deadline: deadline || undefined, petition: petition || undefined,
      meeting: meeting?.id, meetingDate: meeting?.date, meetingUpdatedAt: meeting ? date : undefined,
      supporters: [], rsvps: [], signatures: [], flags: [],
    };
    group.campaigns = [campaign, ...campaigns];
    return { status: action, campaign: campaign.id };
  }

  const id = field(form, "campaign", 1, 64);
  const c = campaigns.find(row => row.id === id);
  check(c, "unavailable");
  if (action === "remove") check(viewer.moderator && reviewable(c, user), "restricted");
  check(formRevision(group, user, c) === form.get("revision"), "stale");
  const result = { status: action, campaign: c.id };
  if (action === "remove") {
    group.campaigns = campaigns.filter(row => row !== c);
    return result;
  }
  if (action === "flag") {
    check(c.author !== user || c.updatedBy !== user, "restricted");
    if (!c.flags.includes(user)) c.flags.push(user);
    return result;
  }

  // Explicit desired state makes a double submission safe. Members can
  // always withdraw consent, including after a deadline or source removal.
  if (action === "support" || action === "sign" || action === "rsvp" || action === "speak") {
    const choice = field(form, "enabled", 1, 1);
    check(choice === "1" || choice === "0", "invalid");
    const enable = choice === "1";
    check(!enable || active(c, today), "closed");
    if (action === "rsvp" || action === "speak") {
      const key = action === "speak" ? "speakers" : "rsvps";
      const entries = c[key] ?? [];
      const others = entries.filter(r => r.user !== user);
      if (enable) {
        if (action === "speak") check(localIssue(c.issueId, communityId), "unavailable");
        const { event, upcoming } = resolve(c, records);
        check(c.meeting && event && upcoming && event.date >= today, "unavailable");
        check(field(form, "meetingDate", 0, 10) === event.date, "stale");
        if (entries.some(r => r.user === user && r.date === event.date)) return result;
        others.push({ user, date: event.date });
      }
      c[key] = others;
    } else {
      check(action !== "sign" || c.petition, "unavailable");
      const key = action === "support" ? "supporters" : "signatures";
      if (enable && !c[key].includes(user)) c[key].push(user);
      if (!enable) c[key] = c[key].filter(memberId => memberId !== user);
    }
    return result;
  }

  check(owner, "restricted");
  // Only changes to the campaign itself create a new milestone. Membership
  // choices neither invalidate another member's form nor trigger an alert.
  const milestone = () => {
    throttle(board, user, "campaign-update", 30, now);
    c.revision = randomUUID();
    c.updatedAt = date;
    c.updatedBy = user;
  };
  if (action === "meeting") {
    check(active(c, today), "closed");
    const event = meetingChoice(form, records, today);
    check(c.meeting !== event?.id || c.meetingDate !== event?.date, "duplicate");
    milestone();
    c.rsvps = c.meeting === event?.id ? c.rsvps.filter(r => r.date === event?.date) : [];
    if (c.speakers) c.speakers = c.meeting === event?.id ? c.speakers.filter(r => r.date === event?.date) : [];
    c.meeting = event?.id;
    c.meetingDate = event?.date;
    c.meetingUpdatedAt = date;
  } else if (action === "outcome") {
    const decision = field(form, "decision", 1, 160);
    const assessment = assessments.find(value => value === form.get("assessment"));
    const note = field(form, "note", 12, 600);
    check(assessment, "invalid");
    const choices = resolve(c, records).choices.filter(row => row.id === decision && row.kind === "decision");
    const item = choices[0];
    check(choices.length === 1 && civicEventDay(item.date) === item.date &&
      item.date >= civicEventDay(c.date)! && item.date <= today, "unavailable");
    check(c.outcome?.decision !== decision || c.outcome.assessment !== assessment || c.outcome.note !== note, "duplicate");
    milestone();
    c.outcome = { decision, assessment, note, date };
  } else if (action === "clear-outcome") {
    check(c.outcome, "unavailable");
    milestone();
    delete c.outcome;
  } else {
    check(action === "close", "invalid");
    check(!c.closedAt, "closed");
    milestone();
    c.closedAt = date;
  }
  return result;
}
