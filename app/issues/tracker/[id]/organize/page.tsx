import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {ArrowLeft,Bookmark,CalendarDays,FileSignature,MessagesSquare,Mic,Users} from "lucide-react";
import {topicById,topicHref,communityName,type Topic} from "@/lib/issue-tracker/topics";
import {watchHref,watchRegion} from "@/lib/meeting-watch/registry";
import {actionPaths} from "@/lib/issue-tracker/organize";
import {getTimeline} from "@/lib/issue-tracker/timeline";
import {trackerViewer} from "@/lib/issue-tracker/follows";
import {updateTracker} from "@/lib/issue-tracker/actions";
import {commentDraft} from "@/lib/issue-tracker/comment-draft";
import {civicEventDay} from "@/lib/events/lifecycle";
import {canRead,issueDiscussion} from "@/lib/participation/forum";
import {issueForumPath} from "@/lib/participation/issue";
import {readForum,accent,muted,secondary} from "@/components/domain/participation";
import {CommentWorksheet} from "@/components/domain/comment-worksheet";
import {IssuePetitions} from "@/components/domain/petition-issues";
import styles from "../../tracker.module.css";

export const dynamic="force-dynamic";
type Params={params:Promise<{id:string}>;searchParams:Promise<{communityId?:string}>};
export async function generateMetadata({params}:Params){
  return {title:"Organize · "+(topicById((await params).id)?.title??"Local issue")+" | Direct Your Democracy"};
}
const sections=[["comment","Public comment",Mic],["groups","Groups",Users],
  ["petitions","Petitions",FileSignature],["debates","Debates",MessagesSquare]] as const;
const panel="dd-panel min-w-0 space-y-4 rounded-2xl p-5 sm:p-6 scroll-mt-24";
const date=new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"});

// Resolve membership on every request. Only a title and a link to an
// accessible campaign or discussion are rendered here, never the board.
async function Community({topic}:{topic:Topic}){
  const path=actionPaths(topic);
  const {data,place,member}=await readForum({communityId:topic.communityId});
  const board=place.id===topic.communityId?data:null;
  const today=civicEventDay(new Date())!;
  const groups=board?.groups.filter(g=>!g.removed&&member&&g.members.includes(member.id))??[];
  const threads=board?.topics.filter(t=>canRead(board,t,member)&&issueDiscussion(t,topic))??[];
  return <>
    <section id="groups" className={panel}>
      <h2 className="text-xl font-bold">Organize with a group</h2>
      <p className={muted}>Plan a campaign, gather support and coordinate who will speak at a meeting. Only members can see group plans.</p>
      {!board&&<p role="status">Group plans are temporarily unavailable.</p>}
      {groups.map(g=>{
        const url=issueForumPath("groups",topic,g.id);
        const active=g.campaigns?.filter(c=>c.issueId===topic.id&&!c.closedAt&&(!c.deadline||c.deadline>=today))??[];
        return <div key={g.id} className="space-y-2 border-t border-[var(--dd-border)] pt-3">
          <h3 className="font-bold"><Link href={url+"#campaigns"}>{g.name} →</Link></h3>
          {active.map(c=><Link key={c.id} className={accent+" block"} href={url+"&campaign="+c.id}>{c.title} →</Link>)}
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {g.author===member?.id&&<Link className={accent} href={url+"&campaign=new"}>Plan a campaign →</Link>}
            <Link className={accent} href={issueForumPath("discussions",topic,g.id)}>Group debate →</Link>
          </div>
        </div>;
      })}
      <Link className={secondary} href={path.groups+"#organize"}>Find or start a group</Link>
    </section>
    <IssuePetitions topic={topic}/>
    <section id="debates" className={panel}>
      <h2 className="text-xl font-bold">Discuss the issue</h2>
      <p className={muted}>Ask a question, compare proposals or bring a source to a text debate. Trusted voices can host video debates.</p>
      {!board&&<p role="status">Member discussions are temporarily unavailable.</p>}
      {threads.slice(0,4).map(t=><div key={t.id}>
        <p className="text-xs font-semibold text-[var(--dd-muted)]">{t.groups.length?"Members only":"Public debate"}</p>
        <Link className={accent} href={path.discussions+"&topic="+t.id}>{t.question} →</Link>
      </div>)}
      <div className="flex flex-wrap gap-2">
        <Link className={secondary} href={path.discussions}>Text debates</Link>
        <Link className={secondary} href={path.debates}>Video debates</Link>
      </div>
    </section>
  </>;
}

export default async function Organize({params,searchParams}:Params){
  const topic=topicById((await params).id);
  if(!topic)notFound();
  const path=actionPaths(topic);
  if((await searchParams).communityId!==topic.communityId)redirect(path.organize);
  const [timeline,viewer,initial]=await Promise.all([getTimeline(topic),trackerViewer(),commentDraft(topic)]);
  const upcoming=timeline.events.filter(e=>e.kind==="upcoming"&&e.day);
  const options=upcoming.map(e=>({token:e.token,label:date.format(new Date(e.day!))+" · "+e.title,
    source:e.sources.find(s=>s.url.startsWith("https://"))?.url??""}));
  const following=!!viewer.follows[topic.id];
  return <div className={styles.page} data-organize={topic.id}>
    <nav className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-[var(--dd-blue)]">
      <Link className="inline-flex items-center gap-1 py-2" href={topicHref(topic)}><ArrowLeft size={15} aria-hidden/>Issue timeline</Link>
      <Link className="py-2" href="/issues/tracker?view=following">My watchlist →</Link>
    </nav>
    <header className={styles.header}>
      <div><p className="dd-kicker">{communityName(topic)} · Take action</p>
        <h1>{topic.title}</h1><p>{topic.question}</p>
      </div>
    </header>
    <nav className={styles.tabs+" mb-5"} aria-label="Ways to organize">
      {sections.map(([id,label,Icon])=><a className={styles.tab} key={id} href={"#"+id}><Icon size={16} aria-hidden/>{label}</a>)}
    </nav>
    <div className="grid items-start gap-4 lg:grid-cols-[1.28fr_1fr] [&_section]:scroll-mt-24">
      <div className="min-w-0 space-y-4">
        <section className={panel+" bg-[var(--dd-teal-soft)]"}>
          <h2 className="flex items-center gap-2 text-xl font-bold"><CalendarDays size={20} aria-hidden/>On the agenda</h2>
          {!upcoming.length?<p className="text-sm leading-6">{timeline.agendasAvailable?"No upcoming action item matches this issue in the indexed agendas.":"Agenda coverage is temporarily unavailable."}{" "}
            <Link className={accent} href={watchRegion(topic.communityId)?watchHref(topic.communityId):"/events?source=official&communityId="+topic.communityId}>Check dates and agendas →</Link></p>:
            upcoming.map((e,i)=><article key={e.token} className="space-y-1 text-sm">
              <time dateTime={e.day!} className="font-semibold text-[var(--dd-teal)]">{date.format(new Date(e.day!))}</time>
              <h3 className="font-semibold">{e.title}</h3><p>{e.detail}</p>
              <div className="flex flex-wrap gap-3">{e.href&&<Link className={accent} href={e.href}>Meeting details →</Link>}
                {options[i].source&&<a className={accent} href={options[i].source} target="_blank" rel="noopener noreferrer">Official agenda ↗</a>}</div>
            </article>)}
          <div className="space-y-3 border-t border-[var(--dd-border)] pt-3">
            <p className={muted}>{following?"You’re following this issue. Check your notification bell for new or revised matches.":"Follow this issue to get in-app alerts when a new or revised action item appears."} Agendas can change before the next refresh.</p>
            {timeline.watchPartial&&<p className={muted}>Some calendars could not be rechecked. Confirm dates with the host.</p>}
            {!viewer.available?<p role="status">Watchlist unavailable</p>:following?
              <Link href="/notifications#issue-updates" className={accent}>See my updates →</Link>:viewer.canFollow?
              <form action={updateTracker}>
                <input type="hidden" name="id" value={topic.id}/><input type="hidden" name="version" value={timeline.version}/>
                <button name="intent" value="follow" className="dd-button-primary min-h-11 px-4 py-2 text-sm">Follow issue</button>
              </form>:<Link className={secondary} href={"/auth?next="+encodeURIComponent(path.organize)}><Bookmark size={16} aria-hidden/>Sign in to follow</Link>}
          </div>
        </section>
        <section id="comment" className={panel}>
          <h2 className="text-xl font-bold">Prepare a public comment</h2>
          <p className={muted}>Check the official notice for the time, location, comment deadline and how to participate. You’ll need to deliver your remarks yourself.</p>
          <CommentWorksheet id={topic.id} title={communityName(topic)+" · "+topic.title} initial={initial} key={topic.id}
            login={"/auth?next="+encodeURIComponent(path.organize+"#comment")} options={options}/>
        </section>
      </div>
      <div className="min-w-0 space-y-4"><Community topic={topic}/></div>
    </div>
  </div>;
}
