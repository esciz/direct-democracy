import "server-only";
import { resolveVideoStatement } from "@/lib/debates/video/store";
import { getCommunityById } from "@/lib/community/communities";
import { publishedQuestions } from "@/lib/news/public";
import { discussionTopics, emptyBoard, square } from "@/lib/participation/forum";
import { publicNames } from "@/lib/participation/member";
import { readCollection } from "@/lib/participation/storage";
import { readAnnouncements } from "@/lib/candidates/announcement-store";
import { announcementPromises, announcementStatement, discussionStatement } from "@/lib/civic/project";
import { figureStatements } from "./public-figures";
import { parseStatementPath, statementHref, type CivicStatement } from "./subject";

// Always retrieve the current public source. A URL or form is never evidence
// that its target remains visible, has the same owner or still says this.
export async function resolveStatement(path: string, options?: { requireOwnershipCheck?: boolean }): Promise<CivicStatement | null> {
  const target = parseStatementPath(path);
  if (!target) return null;
  const { kind, key } = target;
  if (kind === "official" || kind === "candidate") {
    return (await figureStatements(kind, key, options)).find(s => statementHref(s) === path) ?? null;
  }
  if (kind === "video") {
    const transcript = await resolveVideoStatement(key);
    return transcript && statementHref(transcript) === path ? transcript : null;
  }
  if (kind === "announcement") {
    const row = (await readAnnouncements()).find(a => a.id === key);
    if (!row) return null;
    const name = (await publicNames([row.profileId])).get(row.profileId);
    if (!name) return null;
    const result = [announcementStatement(row, name), ...announcementPromises(row, name)].find(s => statementHref(s) === path);
    return result ? { ...result, ownerIds: [row.profileId, row.accountId] } : null;
  }
  const [id, recordId, extra] = key.split(".");
  const place = getCommunityById(id);
  if (!place || !recordId || extra !== undefined) return null;
  const board = await readCollection("forum-" + place.id, emptyBoard);
  const reply = board.replies.find(r => r.id === recordId);
  const published = reply && reply.topic !== square ? await publishedQuestions(place.id) : [];
  const topic = discussionTopics(board, place.id, published).find(t => t.id === (reply?.topic ?? recordId));
  const row = reply ?? (topic && "author" in topic ? topic : undefined);
  if (!row || row.attributed === false || topic?.groups.length || (!topic && reply?.topic !== square)) return null;
  const name = (await publicNames([row.author])).get(row.author);
  const statement = discussionStatement(place, name, topic, reply);
  return statement && statementHref(statement) === path ? { ...statement, ownerIds: [row.author] } : null;
}

export async function localStatements(place: { id: string; name: string }) {
  const board = await readCollection("forum-" + place.id, emptyBoard);
  const rows = board.replies.filter(r => r.topic === square && r.statement && r.attributed !== false);
  const names = await publicNames(rows.map(r => r.author));
  return rows.flatMap(r => {
    const s = discussionStatement(place, names.get(r.author), undefined, r);
    return s ? [s] : [];
  });
}
