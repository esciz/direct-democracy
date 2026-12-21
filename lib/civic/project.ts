import { discussionTopics, square, type Board, type DiscussionTopic, type Reply } from "../participation/forum";
import type { NewsQuestion } from "../news/featured";
import type { Announcement } from "../candidates/announcements";
import { statementHref, type CivicStatement } from "../statements/subject";

export type CivicItem = {
  profileId: string; kind: "Debate" | "Comment" | "Video" | "Announcement" | "Post" | "Petition" | "Statement";
  title: string; text: string; date: string; href: string; communityId?: string; postId?: string;
  statement?: CivicStatement; promises?: CivicStatement[];
};

type Place = { id: string; name: string };
export function discussionHref(place: string, topic?: string, reply?: string) {
  return "/discussions?communityId=" + encodeURIComponent(place) +
    (topic && topic !== square ? "&topic=" + encodeURIComponent(topic) : "") +
    (reply ? "#reply-" + encodeURIComponent(reply) : "");
}

// Resolve from public threads only. Neither an unlinked reply nor a group
// participant's own access to a thread qualifies it for redistribution.
export function discussionStatement(place: Place, author: string | undefined, topic?: DiscussionTopic, reply?: Reply): CivicStatement | undefined {
  const row = reply ?? (topic && "author" in topic ? topic : undefined);
  const text = (reply ? reply.text : topic?.context)?.trim();
  if (!author || !row || row.attributed === false || !text || text.length < 8 || topic?.groups.length ||
      (reply && reply.topic !== (topic?.id ?? square))) return;
  return {
    kind: reply?.statement ? "resident" : "discussion", key: place.id + "." + row.id, author, authorId: row.author,
    form: "original", text, date: row.date,
    context: place.name + " · " + (topic?.question ?? "Town square"),
    href: discussionHref(place.id, topic?.id, reply?.id),
  };
}

export function publicDiscussions(board: Board, place: Place, people: ReadonlyMap<string, string>, published?: readonly NewsQuestion[]) {
  const list: CivicItem[] = [];
  const visible = new Map(discussionTopics(board, place.id, published).filter(t => !t.groups.length).map(t => [t.id, t]));
  for (const topic of visible.values()) {
    if ("editorial" in topic) continue;
    const name = people.get(topic.author);
    if (!name || topic.attributed === false) continue;
    list.push({ kind: "Debate", communityId: place.id, profileId: topic.author, title: topic.question, text: topic.context,
      date: topic.date, href: discussionHref(place.id, topic.id), statement: discussionStatement(place, name, topic) });
  }
  for (const reply of board.replies) {
    const name = people.get(reply.author);
    const topic = visible.get(reply.topic);
    if (!name || reply.attributed === false || (!topic && reply.topic !== square)) continue;
    const statement = discussionStatement(place, name, topic, reply);
    list.push({ kind: reply.statement ? "Statement" : "Comment", communityId: place.id, profileId: reply.author,
      title: topic?.question ?? place.name + " town square", text: reply.text, date: reply.date, statement,
      href: reply.statement && statement ? statementHref(statement) : discussionHref(place.id, topic?.id, reply.id) });
  }
  return list;
}

export function announcementStatement(row: Announcement, author: string): CivicStatement {
  return { kind: "announcement", key: row.id, author, authorId: row.profileId, form: "original", date: row.revision,
    text: row.statement, context: "Statement of intent · " + row.office + " · " + row.jurisdiction,
    href: "/voices/announcements#" + encodeURIComponent(row.id) };
}

export function announcementPromises(row: Announcement, author: string): CivicStatement[] {
  const statement = announcementStatement(row, author);
  return row.promises.map((p, i) => ({
    ...statement, text: [p.title, p.description].filter(Boolean).join("\n"),
    context: [statement.context, "Campaign promise " + (i + 1), p.category].filter(Boolean).join(" · "),
  }));
}

export function orderedWork(items: CivicItem[]) {
  return items.filter(i => Number.isFinite(Date.parse(i.date)))
    .sort((a,b) => Date.parse(b.date) - Date.parse(a.date) || a.href.localeCompare(b.href));
}
