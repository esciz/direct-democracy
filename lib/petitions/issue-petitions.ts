import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { cache } from "react";
import { getLocalCommunityBundle } from "@/lib/community/communities";
import { getActiveVerificationScope } from "@/lib/identity/claim-jurisdiction";
import { getDurableIdentityAccountById } from "@/lib/identity/durable-accounts";
import { actionPaths } from "@/lib/issue-tracker/organize";
import { topicById, type Topic } from "@/lib/issue-tracker/topics";
import { participationMember } from "@/lib/participation/member";
import { changeCollection, readCollection } from "@/lib/participation/storage";

// Independent of browser-local demo petitions and member-only group requests.
// The public projection contains only the text explicitly published, never
// creator IDs, signatures, reports, credentials or a roster of volunteers.
type Petition = {
  status: "published"; id: string; title: string; request: string; created: string;
  author: string; signatures: string[]; reports: string[];
};
type Collection = { topic: string; community: string; rows: Petition[]; recent: { id: string; time: number }[] };
type Actor = { id: string; eligible: boolean; moderator: boolean };
const empty = (t: Topic): Collection => ({ topic: t.id, community: t.communityId, rows: [], recent: [] });
const key = (t: Topic) => "issue-petitions-v1-" + t.id;
export const petitionsHref = (t: Topic) => actionPaths(t).petitions;
export const startHref = (t: Topic) => actionPaths(t).create;
export class PetitionError extends Error {}

function check(value: unknown, code = "invalid"): asserts value {
  if (!value) throw new PetitionError(code);
}

function field(form: FormData, name: string, min: number, max: number) {
  const values = form.getAll(name);
  check(values.length === 1 && typeof values[0] === "string");
  const value = values[0].normalize("NFC").replaceAll("\r\n", "\n").trim();
  check(value.length >= min && value.length <= max && !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value));
  return value;
}

function validate(board: Collection, t: Topic) {
  check(topicById(t.id)?.communityId === t.communityId && board.topic === t.id &&
    board.community === t.communityId && Array.isArray(board.rows) && Array.isArray(board.recent), "unavailable");
  for (const row of board.rows) {
    check(row.status === "published" && /^[0-9a-f-]{36}$/.test(row.id) &&
      typeof row.title === "string" && typeof row.request === "string" && Number.isFinite(Date.parse(row.created)) &&
      typeof row.author === "string" && Array.isArray(row.signatures) && Array.isArray(row.reports) &&
      new Set(row.signatures).size === row.signatures.length, "unavailable");
  }
}

const actor = cache(async (topic: Topic): Promise<Actor | null> => {
  const viewer = await participationMember();
  if (!viewer) return null;
  const account = await getDurableIdentityAccountById(viewer.accountId);
  if (!account || account.userId !== viewer.id || account.status !== "active" || account.disabledAt) return null;

  // Scope and verification must come from the same current voter claim.
  // A separate residency claim or the community picker is insufficient.
  // Mirror the verification dates and independent review used for civic
  // voice access. A petition needs no trusted role or separate voice grant.
  const now = Date.now();
  const claims = account.verificationClaims.filter(c => {
    const reviewer = c.reviewerId?.trim();
    return c.claimType === "voter" && !c.revocationReason &&
      c.verifiedAt && c.verifiedAt.getTime() <= now &&
      reviewer && reviewer !== viewer.accountId && reviewer !== viewer.id &&
      (reviewer === "automated_voter_file_provider" || (c.reviewedAt && c.reviewedAt.getTime() <= now));
  });
  const scope = getActiveVerificationScope(claims);
  const eligible = scope.hasActiveVoterClaim && scope.communityIds.some(id =>
    id === topic.communityId || getLocalCommunityBundle(id).county?.id === topic.communityId ||
    // Carson City is a consolidated city and county. Leave other cities distinct.
    (topic.communityId === "carson-city" && id === "carson-city-county"));
  return { id: viewer.id, moderator: viewer.moderator, eligible };
});

function publicRow(row: Petition) {
  return { id: row.id, title: row.title, request: row.request,
    created: row.created, count: row.signatures.length };
}

const current = cache(async (topic: Topic) => {
  const board = await readCollection(key(topic), () => empty(topic));
  validate(board, topic);
  return board;
});

export async function publicIssuePetitions(topic: Topic) {
  return (await current(topic)).rows.map(publicRow);
}

// Bind a form to its reader, issue and exact immutable text. Another member
// signing should never invalidate the form. Recheck eligibility on each write.
function revision(t: Topic, viewer: Actor, row?: Petition) {
  return createHash("sha256").update(JSON.stringify([
    t.id, t.communityId, viewer.id, row?.id, row?.title, row?.request, row?.created,
  ])).digest("hex");
}

export async function issuePetitionAccess(topic: Topic) {
  const viewer = await actor(topic);
  return { member: !!viewer, eligible: !!viewer?.eligible,
    revision: viewer?.eligible ? revision(topic, viewer) : undefined };
}

export async function issuePetitionBoard(topic: Topic) {
  const [board, viewer] = await Promise.all([current(topic), actor(topic).catch(() => undefined)]);
  return {
    member: !!viewer, eligible: !!viewer?.eligible, accessUnavailable: viewer === undefined,
    rows: board.rows.map(row => ({
      ...publicRow(row), owner: viewer?.id === row.author,
      signed: !!viewer && row.signatures.includes(viewer.id),
      reported: !!viewer && row.reports.includes(viewer.id),
      canRemove: !!viewer?.moderator && viewer.id !== row.author && row.reports.length > 0,
      revision: viewer ? revision(topic, viewer, row) : undefined,
    })),
  };
}

export async function changeIssuePetition(t: Topic, form: FormData) {
  check(topicById(t.id)?.communityId === t.communityId && field(form, "issue", 1, 90) === t.id);
  const viewer = await actor(t);
  check(viewer, "signin");
  const action = field(form, "action", 1, 20);
  const version = field(form, "revision", 64, 64);
  check(field(form, "confirm", 1, 5) === "yes");
  return changeCollection(key(t), () => empty(t), board => {
    validate(board, t);
    if (action === "create") {
      check(viewer.eligible, "verification");
      check(revision(t, viewer) === version, "changed");
      const title = field(form, "title", 8, 140);
      const request = field(form, "request", 40, 2400);
      check(!title.includes("\n"));
      const now = Date.now();
      board.recent = board.recent.filter(x => now - x.time < 3_600_000);
      check(board.recent.filter(x => x.id === viewer.id).length < 3, "rate");
      check(!board.rows.some(x => x.title.toLowerCase() === title.toLowerCase()), "duplicate");
      const id = randomUUID();
      board.recent.push({ id: viewer.id, time: now });
      board.rows.unshift({ status: "published", id, title, request, author: viewer.id, created: new Date(now).toISOString(),
        signatures: [], reports: [] });
      return id;
    }

    const id = field(form, "petition", 36, 36);
    const row = board.rows.find(p => p.id === id);
    check(row && revision(t, viewer, row) === version, "changed");
    if (action === "sign") {
      check(viewer.eligible, "verification");
      if (!row.signatures.includes(viewer.id)) row.signatures.push(viewer.id);
    } else if (action === "unsign") {
      // Moving away or losing local eligibility must not trap a signature.
      row.signatures = row.signatures.filter(value => value !== viewer.id);
    } else if (action === "report") {
      check(viewer.id !== row.author, "restricted");
      if (!row.reports.includes(viewer.id)) row.reports.push(viewer.id);
    } else if (action === "withdraw" || action === "remove") {
      check(action === "withdraw" ? viewer.id === row.author :
        viewer.moderator && viewer.id !== row.author && row.reports.length, "restricted");
      board.rows = board.rows.filter(x => x.id !== row.id);
      return "";
    } else throw new PetitionError("invalid");
    return id;
  });
}
