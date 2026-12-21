import Link from "next/link";
import {ArrowRight, BookmarkCheck, Search, CalendarDays} from "lucide-react";
import {topics,communityName,topicHref,type Topic} from "@/lib/issue-tracker/topics";
import {trackerViewer} from "@/lib/issue-tracker/follows";
import {getTimeline,unreadEvents} from "@/lib/issue-tracker/timeline";
import {regions} from "@/lib/news/regions";
import styles from "./tracker.module.css";

export const dynamic="force-dynamic";
export const metadata={title:"Issue tracker | Direct Your Democracy"};
type Params={communityId?:string;view?:string;q?:string;tracker?:string};
function href(communityId:string,q:string,following=false){
  const params=new URLSearchParams();
  if(communityId)params.set("communityId",communityId);
  if(q)params.set("q",q);
  if(following)params.set("view","following");
  return "/issues/tracker"+(params.size?"?"+params:"");
}
async function Card({topic,seen}:{topic:Topic;seen?:string[]}){
  const timeline=await getTimeline(topic);
  const unread=unreadEvents(timeline,seen).length;
  const next=timeline.events.find(e=>e.kind==="upcoming");
  const recent=next??timeline.events.find(e=>e.day);
  return <Link href={topicHref(topic)} prefetch={false} data-topic={topic.id} className={styles.card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="dd-kicker">{communityName(topic)}</span>
      {seen && <span className={styles.new}><BookmarkCheck className="mr-1 inline" size={15} aria-hidden/>{unread?unread+" new":"Following"}</span>}
    </div>
    <div><h2>{topic.title}</h2><p>{topic.question}</p></div>
    <div className={styles.foot}>
      <span>{timeline.events.length} {timeline.events.length===1?"entry":"entries"}</span>
      {recent?.day && <><span>·</span>{next && <CalendarDays size={14} aria-hidden/>}<time dateTime={recent.day}>
        {next?"Up next":"Latest"} {new Date(recent.day).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"})}</time></>}
      <ArrowRight className="ml-auto text-[var(--dd-blue)]" size={19} aria-hidden/>
    </div>
  </Link>;
}
export default async function Tracker({searchParams}:{searchParams:Promise<Params>}){
  const [params,viewer]=await Promise.all([searchParams,trackerViewer()]);
  const following=params.view==="following";
  const community=typeof params.communityId==="string"?params.communityId:"";
  const q=typeof params.q==="string"?params.q.trim().slice(0,100):"";
  const filters=q.toLowerCase().split(/\s+/);
  const matches=topics.filter(t=>(following?!!viewer.follows[t.id]:!community||community===t.communityId)
    && filters.every(term=>[t.title,t.question,communityName(t),...t.terms,...t.caseIds].join(" ").toLowerCase().includes(term)));
  const places=regions.filter(place=>topics.some(t=>t.communityId===place.communityId));
  return <div className={styles.page}>
    <header className={styles.header}>
      <div><p className="dd-kicker">Local accountability</p><h1>Issue tracker</h1>
      <p>Follow a local issue from the first report through votes, contracts and payments. Check the sources, prepare a public comment or organize with a group.</p></div>
      <Link className="dd-button-secondary inline-flex min-h-11 items-center px-4 text-sm" href="/issues">Browse all issue hubs</Link>
    </header>
    <div className={styles.toolbar}>
      <nav className={styles.tabs} aria-label="Tracked communities">
        {[{communityId:"",name:"All issues"},...places].map(p=><Link key={p.name} className={styles.tab}
          aria-current={!following&&community===p.communityId?"page":undefined} href={href(p.communityId,q)}>{p.name}</Link>)}
        <Link className={styles.tab} aria-current={following?"page":undefined} href={href("",q,true)}><BookmarkCheck size={16} aria-hidden/>Following</Link>
      </nav>
      <form action="/issues/tracker" role="search" className="flex min-w-0 grow gap-2 sm:max-w-xs">
        {following?<input type="hidden" name="view" value="following"/>:community?<input type="hidden" name="communityId" value={community}/>:null}
        <input type="search" name="q" aria-label="Search tracked issues" className="dd-input min-w-0 grow px-3 py-2 text-sm" defaultValue={q} maxLength={100} placeholder="Search issues or vendors"/>
        <button className="dd-button-primary inline-flex h-11 w-11 shrink-0 items-center justify-center" aria-label="Search"><Search size={17}/></button>
      </form>
    </div>
    {(!viewer.available||params.tracker==="error")&&<p role="status" className="my-4 text-sm">We couldn’t confirm your watchlist. Reload before making changes.</p>}
    {following&&!viewer.canFollow&&viewer.available?<section className="dd-panel mt-5 space-y-3 p-5">
      <h2 className="text-lg font-bold">Keep a private watchlist</h2>
      <p>Sign in with a verified account to save issues and see new entries here. You can read every timeline without signing in.</p>
      <Link className="inline-block font-bold text-[var(--dd-blue)]" href={"/auth?next="+encodeURIComponent(href("",q,true))}>Sign in →</Link></section>:
      <div className={styles.grid}>
        {matches.map(topic=><Card key={topic.id} topic={topic} seen={viewer.follows[topic.id]}/>)}
        {!matches.length && (!following||viewer.available) && <p className="col-span-full py-4">
          {q?"No tracked issues match this search.":following?"Open an issue and select Follow issue to add it here.":"We don’t track issues in this community yet."}{" "}
          <Link href={href("","")} className="font-semibold text-[var(--dd-blue)]">See all tracked issues →</Link></p>}
      </div>}
  </div>;
}
