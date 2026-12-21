import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { participationMember } from "@/lib/participation/member";
import { changeCollection, readCollection } from "@/lib/participation/storage";
import { topicById } from "./topics";

type History = Record<string, string[]>;
type Viewer = { canFollow: boolean; available: boolean; follows: History };
const empty = (): History => ({});
const historyLimit = 500;
const token = /^[a-f0-9]{64}$/;

// Each private collection belongs to one durable account. The data contains
// only topic IDs and hashes of public events, never account or profile data.
function key(accountId: string) {
  if (!accountId) throw new Error("missing_account");
  return "issue-follows-v1-" + createHash("sha256").update(accountId).digest("hex");
}

function check(history: History) {
  if (!history || typeof history !== "object" || Array.isArray(history)) throw new Error("invalid_history");
  for (const [id, seen] of Object.entries(history)) {
    if (Object.hasOwn(Object.prototype, id) || !Array.isArray(seen) || seen.length > historyLimit ||
        seen.some(value => typeof value !== "string" || !token.test(value))) throw new Error("invalid_history");
  }
}

export const trackerViewer = cache(async (): Promise<Viewer> => {
  let canFollow = false;
  try {
    const member = await participationMember();
    if (!member?.accountId) return { canFollow, available: true, follows: {} };
    canFollow = true;
    const stored = await readCollection(key(member.accountId), empty);
    check(stored);
    const follows = Object.fromEntries(Object.entries(stored).filter(([id]) => topicById(id)?.id === id));
    return { canFollow, available: true, follows };
  } catch {
    return { canFollow, available: false, follows: {} };
  }
});

export class TrackerChanged extends Error {}

export async function saveFollow(accountId: string, id: string, intent: "follow" | "unfollow" | "read", visible: string[]) {
  if (topicById(id)?.id !== id || Object.hasOwn(Object.prototype, id) ||
      visible.length > historyLimit || visible.some(t => typeof t !== "string" || !token.test(t))) {
    throw new Error("invalid_timeline");
  }
  return changeCollection(key(accountId), empty, history => {
    check(history);
    const following = Object.hasOwn(history, id);
    if (intent === "follow" ? following : !following) throw new TrackerChanged();
    if (intent === "unfollow") {
      delete history[id];
      return "unfollowed";
    }
    // Keep the latest visible events first, then prior entries in case a
    // source was offline during this refresh. A revised event has a new token.
    history[id] = [...new Set([...visible, ...(history[id] ?? [])])].slice(0, historyLimit);
    return intent === "follow" ? "followed" : "read";
  });
}
