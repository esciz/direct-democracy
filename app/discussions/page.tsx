import { MoreNewsQuestions, NewsQuestion } from "@/components/domain/news-question";
import { publishedQuestions } from "@/lib/news/public";
import { discussionStatement } from "@/lib/civic/project";
import { StatementLink } from "@/components/domain/statement-link";
import Link from "next/link";
import { ArrowLeft, ArrowRight, LockKeyhole, MessageCircle, MessagesSquare } from "lucide-react";
import { PageIntro } from "@/components/ui/page-intro";
import { ForumNav, ForumStatus, Scope, SignIn, Byline, accent, button, secondary, input, label, muted, readForum, type Params } from "@/components/domain/participation";
import { participate } from "@/lib/participation/actions";
import { canRead, discussionTopics, validSubject, positions, square, type DiscussionTopic, type Reply, type Topic } from "@/lib/participation/forum";
import { publicNames } from "@/lib/participation/member";

export const metadata = { title: "Text debates | Direct Democracy" };
const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const date = (day: string) => new Date(day).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" }) + " PT";

export default async function DiscussionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { data, member, place } = await readForum(params);
  const path = "/discussions?communityId=" + place.id;
  const groupPath = "/groups?communityId=" + place.id;
  const mine = data?.groups.filter(g => member && g.members.includes(member.id)) ?? [];
  const groups = data?.groups.filter(g => !g.removed && g.members.length) ?? [];
  const group = mine.find(g => g.id === params.group);
  const published = data && (!params.topic || !data.topics.some(t => t.id === params.topic))
    ? await publishedQuestions(place.id) : [];
  const visible = data ? discussionTopics(data, place.id, published).filter(t => canRead(data, t, member)) : [];
  const topic = visible.find(t => t.id === params.topic);
  const thread = topic?.id ?? square;
  const inaccessible = Boolean(params.topic && params.topic !== square && !topic);
  const replies = data?.replies.filter(r => r.topic === thread) ?? [];
  const source = params.source && validSubject(params.source) ? params.source : undefined;
  const returnPath = params.topic && /^[a-f0-9-]{36}$/.test(params.topic) ? path + "&topic=" + params.topic :
    source ? path + "&" + new URLSearchParams({ source, q: typeof params.q === "string" ? params.q.slice(0, 160) : "" }) : path;
  const scoped = visible.filter(t => !group || t.groups.includes(group.id));
  const questions = scoped.flatMap(t => "editorial" in t ? [t.editorial] : []);
  const list = scoped.filter(t => !("editorial" in t) || t.id === questions[0]?.topicId);
  const names = await publicNames([...replies.map(r => r.author), ...(topic && "author" in topic ? [topic.author] : [])]);
  const link = (id: string) => path + "&topic=" + id;
  const title = (row: DiscussionTopic) => "editorial" in row ? "Public · In the news" : row.groups.length ? row.groups.map(id => groups.find(g => g.id === id)?.name ?? "Group").join(" + ") : "Public";
  const actions = (row: Topic | Reply) => member && (
    <form action={participate} className="flex items-center gap-2 text-xs">
      <Scope place={place.id} />
      <input type="hidden" name="topic" value={thread} />
      <input type="hidden" name="target" value={row.id} />
      {(member.id === row.author || member.moderator) ?
        <button className={accent} name="action" value="remove">Remove</button> :
        row.flags.includes(member.id) ? <span className={muted}>Flagged</span> :
        <button name="action" value="flag" className="text-[var(--dd-muted)] hover:underline">Report</button>}
    </form>
  );
  const editor = (parent?: string) => member && (
    <form action={participate} className="space-y-3">
      <Scope place={place.id} />
      <input type="hidden" name="topic" value={thread} />
      {parent && <input type="hidden" name="parent" value={parent} />}
      {topic && <label className={label}>Your perspective
        <select name="position" className={input}><option value="">General comment</option>
          {positions.map(p => <option key={p}>{p}</option>)}
        </select>
      </label>}
      <label className={label}>{parent ? "Your reply" : "Add a comment"}
        <textarea name="text" className={input} rows={3} minLength={2} maxLength={1600} required
          placeholder="Share a local experience, a question or evidence. Focus on the idea." />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={muted}>{member.publicName ?? "Community member"} · {topic?.groups.length ? "Group members only" : member.publicName ? "Public · appears on your civic résumé" : "Public · name hidden"}</p>
        <button name="action" value="comment" className={button}>{parent ? "Post reply" : "Post comment"}</button>
      </div>
    </form>
  );

  return <div className="mx-auto max-w-5xl space-y-6 py-6 [overflow-wrap:anywhere]">
    <ForumNav current="discussions" place={place.id} />
    <PageIntro eyebrow={place.name} title="Text debates" description="Ask a local question, make a case or hear another perspective. Anyone can read public conversations." />
    <Link className={accent + " inline-flex min-h-10 items-center gap-2"} href={"/statements?communityId=" + place.id}>Check or share a public statement <ArrowRight size={15} aria-hidden /></Link>
    {group && <Link className={accent+" inline-flex min-h-10 items-center gap-2"} href={groupPath+"&group="+group.id}>Back to {group.name} updates →</Link>}
    <ForumStatus id={place.id} status={params.status} available={!!data} page="discussions" />
    {data && <>
      {!member && !(topic && "editorial" in topic) && <>
        {source && <Link className={accent} href={source}>View linked {source.startsWith("/events/") ? "meeting" : "issue"}</Link>}
        <SignIn path={returnPath} />
      </>}
      {inaccessible ? <div className="dd-panel space-y-3 p-6">
        <h2 className="text-xl font-bold">This conversation isn’t available</h2>
        <p className={muted}>It may have been removed or limited to group members.</p>
        <Link href={path} className={accent}>Browse available topics</Link>
      </div> : <>
        {!topic && <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">{group ? group.name : "Debate a topic"}</h2>
            <Link className={accent} href={group ? path : groupPath}>{group ? "All debates" : "Find or create a group"} <ArrowRight size={15} className="inline" aria-hidden /></Link>
          </div>
          {member && <details className="dd-panel p-5" open={Boolean(group || params.q || params.new)}>
            <summary className="cursor-pointer text-base font-semibold text-[var(--dd-blue)]">Start a text debate</summary>
            <form action={participate} className="mt-4 grid gap-4">
              <Scope place={place.id} />
              {source && <><input type="hidden" name="source" value={source} /><Link className={accent} href={source}>View linked {source.startsWith("/events/") ? "meeting" : "issue"}</Link></>}
              <label className={label}>Question
                <input className={input} name="question" defaultValue={typeof params.q === "string" ? params.q.slice(0, 160) : ""} minLength={8} maxLength={160} required placeholder="Should buses run later on weeknights?" />
              </label>
              <label className={label}>Context or opening argument (optional)
                <textarea name="context" rows={3} maxLength={900} className={input} placeholder="What should people weigh before they decide?" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>Who can read and reply?
                  <select className={input} name="audience" defaultValue={group?.id ?? ""}>
                    <option value="">Public</option>
                    {mine.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </label>
                <label className={label}>Second group (optional)
                  <select className={input} name="partner" disabled={!mine.length}>
                    <option value="">No second group</option>
                    {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </label>
              </div>
              <p className={muted}>{mine.length ? "For a discussion between two groups, select your group first. Current and future members of either group can read and respond. Open groups accept anyone who joins." : "Join a group to start a members-only discussion."} Contributions reflect individual views.</p>
              <button name="action" value="create-topic" className={button + " justify-self-start"}>Start debate</button>
            </form>
          </details>}
          <div className="grid gap-3 sm:grid-cols-2">
            {!group && <Link href={link(square) + "#town-square"} className="dd-tile block p-5">
              <p className="dd-kicker flex items-center gap-2"><MessagesSquare size={16} aria-hidden />Public · {count(replies.length, "comment")}</p>
              <h3 className="mt-3 text-xl font-bold">Town square</h3>
              <p className={muted + " mt-2"}>What should {place.name} be talking about?</p>
            </Link>}
            {[...list].sort((a,b) => source ? Number(b.source === source) - Number(a.source === source) : 0).map(t => <Link key={t.id} href={"editorial" in t ? t.editorial.discussionHref : link(t.id)} className="dd-tile block min-w-0 p-5">
              <p className="dd-kicker flex items-center gap-2">{t.groups.length ? <LockKeyhole className="shrink-0" aria-hidden size={15} /> : <MessageCircle aria-hidden size={15} />}{title(t)}</p>
              <h3 className="mt-3 text-lg font-bold leading-snug">{t.question}</h3>
              <p className={muted + " mt-2"}>{count(data.replies.filter(r => r.topic === t.id).length, "response")} · {date(t.date)}</p>
            </Link>)}
          </div>
          <MoreNewsQuestions stories={questions.slice(1)} surface="discussion" />
          {group && !list.length && <p className={muted}>No debates for this group yet. Ask the first question above.</p>}
        </>}
        {!group || topic ? <section className="space-y-4" id="town-square">
          {topic && <Link href={path} className={accent}><ArrowLeft size={15} aria-hidden className="inline" /> All debates</Link>}
          <div className="dd-panel space-y-4 p-5 sm:p-6">
            {topic && "editorial" in topic ? <>
              <NewsQuestion story={topic.editorial} surface="discussion" />
              {!member && <SignIn path={returnPath} />}
            </> : topic ? <>
              <p className="dd-kicker">{title(topic)}</p>
              <h2 className="text-2xl font-bold leading-tight">{topic.question}</h2>
              {topic.source && validSubject(topic.source) && <Link className={accent} href={topic.source}>View linked {topic.source.startsWith("/events/") ? "meeting" : "issue"}</Link>}
              <p className="whitespace-pre-wrap leading-7">{topic.context}</p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Byline name={topic.attributed === false ? undefined : names.get(topic.author)} user={topic.author} mine={topic.author === member?.id} />
                <span className={muted}>{date(topic.date)}</span>
                {actions(topic)}
                <StatementLink statement={discussionStatement(place, names.get(topic.author), topic)} />
              </div>
            </> : <>
              <p className="dd-kicker">Open discussion · Public</p>
              <h2 className="text-2xl font-bold leading-tight">Town square</h2>
              <p className={muted}>Share a local concern, ask for context or suggest a solution. Anyone can read these comments.</p>
            </>}
            {member && <div className="border-t border-[var(--dd-border)] pt-4">{editor()}</div>}
          </div>
          <h3 className="text-lg font-bold">Responses ({replies.length})</h3>
          {!replies.length && <p className={muted}>No responses yet.</p>}
          {replies.map(r => {
            const parent = replies.find(row => row.id === r.parent);
            return <article className="dd-panel space-y-3 p-5" key={r.id} id={"reply-" + r.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Byline name={r.attributed === false ? undefined : names.get(r.author)} user={r.author} mine={r.author === member?.id} />
                {r.position && <span className="dd-chip rounded-full px-3 py-1 text-sm">{r.position}</span>}
                <span className={muted}>{date(r.date)}</span>
              </div>
              {parent && <a className={muted + " block border-l-2 border-[var(--dd-border)] pl-3 hover:underline"} href={"#reply-" + parent.id}>In reply to “{parent.text.slice(0, 90)}{parent.text.length > 90 ? "…" : ""}”</a>}
              <p className="whitespace-pre-wrap leading-7">{r.text}</p>
              <StatementLink statement={discussionStatement(place, names.get(r.author), topic, r)} />
              {member && <div className="flex flex-wrap items-start justify-between gap-3">
                <details className="min-w-0 flex-1"><summary className={accent + " cursor-pointer"}>Reply</summary><div className="mt-3">{editor(r.id)}</div></details>
                {actions(r)}
                {member.id === r.author && !topic?.groups.length &&
                  <Link className={accent} href={"/voices/review?communityId=" + place.id + "&example=" + r.id}>Use for voice review</Link>}
              </div>}
            </article>;
          })}
        </section> : <Link className={secondary} href={path}>Go to public discussions</Link>}
      </>}
      {member?.moderator && <details className="dd-panel p-5">
        <summary className="cursor-pointer font-bold">Flagged content for review</summary>
        {[...data.topics, ...data.replies].filter(r => r.flags.length).map(r =>
          <form key={r.id} className="mt-4 space-y-2" action={participate}>
            <Scope place={place.id} />
            <input type="hidden" name="topic" value={"topic" in r ? r.topic : r.id} />
            <input type="hidden" name="target" value={r.id} />
            <p>{"text" in r ? r.text : r.question + " " + r.context}</p>
            <button className={secondary} name="action" value="remove">Remove flagged content</button>
          </form>)}
      </details>}
    </>}
  </div>;
}
