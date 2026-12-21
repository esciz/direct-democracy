import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {ArrowLeft,ArrowUpRight,Banknote,Bookmark,BookmarkCheck,CalendarDays,Check,FileSignature,HandCoins,Landmark,MessagesSquare,Newspaper,ReceiptText,Vote} from "lucide-react";
import {topicById,topicHref,trackerHref,communityName} from "@/lib/issue-tracker/topics";
import {type Event,type Timeline,getTimeline,unreadEvents} from "@/lib/issue-tracker/timeline";
import {trackerViewer} from "@/lib/issue-tracker/follows";
import {updateTracker} from "@/lib/issue-tracker/actions";
import {supplyHref} from "@/lib/records/source-topics";
import {newsDate} from "@/lib/news/coverage";
import {watchHref,watchRegion} from "@/lib/meeting-watch/registry";
import {organizeHref} from "@/lib/issue-tracker/organize";
import styles from "../tracker.module.css";

export const dynamic="force-dynamic";
type Params={params:Promise<{id:string}>;searchParams:Promise<{communityId?:string;show?:string;tracker?:string}>};
export async function generateMetadata({params}:Params){
  return {title:(topicById((await params).id)?.title??"Issue tracker")+" | Direct Your Democracy"};
}

const types={
  upcoming:["Upcoming agenda",CalendarDays], agenda:["Agenda",CalendarDays], decision:["Decision",Landmark],
  vote:["Vote",Vote],proposal:["Proposal",FileSignature],contract:["Contract",FileSignature],
  payment:["Payment record",Banknote],invoice:["Invoice",ReceiptText],contribution:["Campaign contribution",HandCoins],
  news:["News",Newspaper],debate:["Discussion & debate",MessagesSquare],
} as const;
const kinds:Record<string,Event["kind"][]>={
  Decisions:["upcoming","agenda","decision","vote","proposal"],Funding:["contribution"],Spending:["contract","invoice","payment"],News:["news"],Debates:["debate"],
};
const statuses={documented:"",possible:"Possible match",pending:"Needs review",conflict:"Records differ"};
const currency=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const date=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const notices=new Map(Object.entries({
  followed:"You’re following this issue. New entries will appear in your watchlist.",unfollowed:"Removed from your watchlist.",
  read:"You’re caught up.",changed:"The records or your watchlist changed. Check the latest entries and try again.",
  signin:"Sign in with a verified account to follow issues.",error:"We couldn’t confirm that change. Please reload and try again.",
}));

function Moment({event:e,isNew}:{event:Event;isNew:boolean}){
  const [label,Icon]=types[e.kind];
  const flag=e.status&&statuses[e.status];
  return <li className={styles.line} data-kind={e.kind} data-day={e.day??""}>
    <span className={styles.pin}><Icon size={17} aria-hidden/></span>
    <div className={styles.when}>
      <span>{label}</span>
      {e.day?<time dateTime={e.day}>{date.format(new Date(e.day))}</time>:"Exact date unknown"}
      {isNew&&<span className={styles.new}>New</span>}
    </div>
    <article className={styles.body}>
      {flag&&<span className="dd-chip-warning mb-2 inline-block rounded-lg px-2 py-1 text-xs font-semibold">{flag}</span>}
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="min-w-0 flex-1 basis-56">{e.title}</h3>
        {e.cents!==undefined&&<strong className="text-base tabular-nums">{currency.format(e.cents/100)}</strong>}
      </div>
      {e.reference&&<p className={styles.meta}>{e.reference}</p>}
      {e.recipient&&<p>Reported recipient · {e.recipient}</p>}
      {e.detail&&<p>{e.detail}</p>}
      <div className={styles.links}>
        {e.href&&<Link prefetch={false} href={e.href}>{e.action} →</Link>}
        {e.video&&<Link href={e.video}>Video debate →</Link>}
        {e.sources.filter(s=>s.url.startsWith("https://")).map(({url,label},i)=>
          <a key={url+i} href={url} target="_blank" rel="noopener noreferrer">{label}<ArrowUpRight size={14} aria-hidden/></a>)}
      </div>
    </article>
  </li>;
}

function Control({timeline,intent}:{timeline:Timeline;intent:"follow"|"unfollow"|"read"}){
  const Icon=intent==="follow"?Bookmark:intent==="read"?Check:BookmarkCheck;
  return <form action={updateTracker}>
    <input type="hidden" name="id" value={timeline.topic.id}/>
    <input type="hidden" name="version" value={timeline.version}/>
    <button name="intent" value={intent} className={(intent==="unfollow"?"dd-button-secondary":"dd-button-primary")+" inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm"}>
      <Icon size={17} aria-hidden/>{intent==="follow"?"Follow issue":intent==="unfollow"?"Unfollow":"Mark all as read"}
    </button>
  </form>;
}

export default async function IssueTimeline({params,searchParams}:Params) {
  const topic=topicById((await params).id);
  if(!topic)notFound();
  const query=await searchParams,url=topicHref(topic);
  if(query.communityId!==topic.communityId)redirect(url);
  const [timeline,viewer]=await Promise.all([getTimeline(topic),trackerViewer()]);
  const {events,warnings,gaps,context,cases}=timeline;
  const seen=viewer.follows[topic.id];
  const unseen=unreadEvents(timeline,seen);
  const upcoming=events.filter(e=>e.kind==="upcoming");
  const group=(name:string)=>events.filter(e=>kinds[name].includes(e.kind));
  const filters=[{name:"All",rows:events},...(unseen.length?[{name:"New",rows:unseen}]:[]),
    ...Object.keys(kinds).map(name=>({name,rows:group(name)})).filter(f=>f.rows.length)];
  const current=filters.find(f=>f.name.toLowerCase()===query.show)??filters[0];
  const notice=notices.get(query.tracker??"");
  const label=communityName(topic);
  const funding=group("Funding").length>0;
  return <div className={styles.page} data-issue-timeline={topic.id}>
    <nav className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-[var(--dd-blue)]">
      <Link className="inline-flex items-center gap-1 py-2" href={trackerHref(topic.communityId)}><ArrowLeft size={15} aria-hidden/>{label} issues</Link>
      <Link className="py-2" href="/issues/tracker?view=following">My watchlist →</Link>
    </nav>
    <header className={styles.header}>
      <div><p className="dd-kicker">{label} · Issue tracker</p><h1>{topic.title}</h1><p>{topic.question}</p></div>
      {!viewer.available?<span role="status">Watchlist unavailable</span>:viewer.canFollow?
        <div className="flex flex-wrap gap-2">
          <Control timeline={timeline} intent={seen?"unfollow":"follow"}/>
          {!!unseen.length&&<Control timeline={timeline} intent="read"/>}
        </div>:
        <Link className="dd-button-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm" href={"/auth?next="+encodeURIComponent(url)}>
          <Bookmark size={17} aria-hidden/>Sign in to follow</Link>}
    </header>
    {notice&&<p role="status" className="mb-4 rounded-xl bg-[var(--dd-blue-soft)] px-4 py-3 text-sm">{notice}</p>}
    <div className="mb-6 space-y-2 rounded-2xl border border-[var(--dd-border)] bg-[var(--dd-panel)] p-4 sm:p-5">
      <h2 className="font-bold">What the records show</h2>
      {context&&<p className="leading-6 text-[var(--dd-secondary)]">{context}</p>}
      {cases.map(c=><p className="text-[var(--dd-secondary)]" key={c.id}>{c.summary}</p>)}
      {!context&&!cases.length&&<p>Check the individual sources below for the latest evidence.</p>}
      {funding&&<p className="text-sm font-medium text-[var(--dd-purple)]">Timing alone cannot show that a contribution influenced a decision.</p>}
      <div className="flex flex-wrap items-start gap-2 pt-1 text-sm font-semibold text-[var(--dd-teal)]">
        <CalendarDays size={17} className="mt-0.5 shrink-0" aria-hidden/>
        {upcoming.length?<Link className="flex-1" href={url+"#timeline"}>Next agenda item · {date.format(new Date(upcoming[0].day!))} →</Link>:
          <span className="flex-1">{timeline.agendasAvailable?"No upcoming match in the indexed agendas.":"Upcoming agenda coverage is unavailable."}{" "}
            <Link className="text-[var(--dd-blue)]" href={watchRegion(topic.communityId)?watchHref(topic.communityId):"/events?source=official&communityId="+topic.communityId}>Check meetings →</Link></span>}
      </div>
    </div>
    <nav aria-label="Take action" className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold text-[var(--dd-blue)]">
      <Link className="dd-button-primary inline-flex min-h-11 items-center px-4 py-2" href={organizeHref(topic)}>Organize around this issue →</Link>
      {Object.entries({comment:"Prepare a comment",groups:"Groups",petitions:"Petitions",debates:"Debates"}).map(([id,label])=>
        <Link key={id} href={organizeHref(topic)+"#"+id} className="py-2">{label}</Link>)}
    </nav>
    <div className={styles.layout}>
      <section className={styles.stream} id="timeline" aria-label="Issue timeline">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-xl font-bold">Timeline</h2>
          {seen&&<span className={styles.new}>{unseen.length?unseen.length+" new or revised":"Following"}</span>}
        </div>
        <nav className={styles.tabs} aria-label="Filter timeline">
          {filters.map(f=><Link key={f.name} prefetch={false} className={styles.tab} aria-current={current===f?"page":undefined}
            href={url+(f.name==="All"?"":"&show="+f.name.toLowerCase())+"#timeline"}>{f.name} <span>{f.rows.length}</span></Link>)}
        </nav>
        <ol className={styles.entries}>{current.rows.map(e=><Moment key={e.token} event={e} isNew={unseen.includes(e)}/>)}</ol>
        {!events.length&&<p>There are no matching records available right now.</p>}
      </section>
      <aside className={styles.aside}>
        {!!gaps.length&&<section className={styles.side+" "+styles.open}>
          <h2>What’s still unclear</h2>
          {gaps.map(gap=><p key={gap}>{gap}</p>)}
          <Link className="font-semibold text-[var(--dd-blue)]" href={supplyHref(topic.communityId==="washoe-county"?"washoe-contracts":topic.caseIds.length?"carson-payments":"nevada-minutes",label+" · "+topic.title)}>Share a source for review →</Link>
        </section>}
        <section className={styles.side}>
          <h2>About this timeline</h2>
          <p>New items appear as local news, official records and approved discussions change. Dates can differ from when records became public.</p>
          <p>Agendas can change. A spending limit or an invoice alone does not show what was paid.</p>
          {!funding&&<p>No campaign contribution is linked in the reviewed records.</p>}
          {timeline.checkedAt&&<p className="text-xs">News checked {newsDate(timeline.checkedAt)}</p>}
          {warnings.length>0&&<p className="text-sm font-semibold">{warnings.join(" ")}</p>}
          <Link className="font-semibold text-[var(--dd-blue)]" href={"/news?communityId="+topic.communityId}>Read local news →</Link>
          <Link className="font-semibold text-[var(--dd-blue)]" href={"/accountability?view=timeline&communityId="+topic.communityId}>Explore spending →</Link>
        </section>
      </aside>
    </div>
  </div>;
}
