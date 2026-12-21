import type {coverage} from "@/lib/meeting-watch/reliability";
import Link from "next/link";
import {ArrowUpRight,CalendarClock,FileText} from "lucide-react";

import {topics,topicHref} from "@/lib/issue-tracker/topics";
import {organizeHref} from "@/lib/issue-tracker/organize";
import {agendaExcerpt} from "@/lib/meeting-watch/summary";
import {actionItem} from "@/lib/issue-tracker/meetings";
import {beforeStart,localMinute,type Notice} from "@/lib/meeting-watch/edition";
import type {WatchMeeting} from "@/lib/meeting-watch/types";
import type {WatchView} from "@/lib/meeting-watch/read";
import {watchHref,watchRegion,type WatchRegion} from "@/lib/meeting-watch/registry";

const link="inline-flex items-center gap-1 py-1 text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const small="text-sm leading-6 text-[var(--dd-muted)]";
const label=new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const timestamp=(region:WatchRegion)=>new Intl.DateTimeFormat("en-US",{timeZone:region.timeZone,month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const date=(day:string)=>label.format(Date.parse(day));
const time=(region:WatchRegion,t?:string)=>t?((Number(t.slice(0,2))+11)%12+1)+t.slice(2)+(t<"12:00"?" AM":" PM")+" "+region.zoneLabel:"Time pending";
const when=(region:WatchRegion,m:WatchMeeting)=>date(m.day)+" · "+time(region,m.time);
const change={new:"New to watch",posted:"Agenda posted",revised:"Updated listing",moved:"Schedule changed",cancelled:"Canceled",restored:"Back on calendar"};
export const upcoming=(view:WatchView,now:number)=>view.current.filter(m=>m.status!=="cancelled"&&beforeStart(m,now,view.region.timeZone));

export function WatchSummary({view,now}:{view:WatchView;now:number}){
  const next=upcoming(view,now)[0],href=watchHref(view.region.id);
  return <section className="dd-panel flex min-w-0 flex-wrap items-center justify-between gap-3 p-4 sm:p-5" aria-label={view.region.name+" meeting watch"}>
    <div className="min-w-0 flex-1 basis-64 space-y-1">
      <p className="dd-kicker inline-flex items-center gap-2"><CalendarClock size={16} aria-hidden/>{view.region.name} · Meeting watch</p>
      {next?<><h2 className="font-bold">{next.body}</h2>
        <p className={small}>{when(view.region,next)} · {next.agendaUrl?"Agenda posted":"Agenda pending"}</p></>:
        <h2 className="font-bold">{view.saved.length?view.saved.length+" published dates being rechecked":view.stale||view.partial?"Calendar updates are pending.":"No upcoming dates found in the calendars checked."}</h2>}
      <p className={small}>{view.lastSuccess?"Last successful read "+timestamp(view.region).format(Date.parse(view.lastSuccess))+". ":""}
        {(view.stale||view.partial)&&"Coverage is incomplete."}</p>
    </div>
    <Link className="dd-button-secondary inline-flex min-h-11 items-center px-4 text-sm" href={href}>View dates and agendas →</Link>
  </section>;
}

function OfficialLink({href,children}:{href:string;children:string}){
  return <a href={href} className={link} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={15} aria-hidden/></a>;
}

export function NoticeCard({row,region,now}:{row:Notice;region:string;now:number}){
  const jurisdiction=watchRegion(region)!;
  const cancelled=row.status==="cancelled",future=!cancelled&&beforeStart(row,now,jurisdiction.timeZone);
  const matches=cancelled?[]:topics.filter(t=>t.communityId===region).flatMap(t=>{
    const items=row.items.filter(i=>actionItem(t,i.title));
    return items.length?[{topic:t,items}]:[];
  });
  const recent=now-Date.parse(row.changedAt)<48*3600_000;
  const deadline=row.commentClose;
  return <article className="dd-panel scroll-mt-24 space-y-3 p-4 sm:p-5" id={"notice-"+row.id} data-meeting={row.id}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <time dateTime={row.day} className="font-semibold text-[var(--dd-teal)]">{when(jurisdiction,row)}</time>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {(cancelled||row.change==="moved"||recent&&(row.change!=="new"||future))&&
          <span className={(cancelled?"dd-chip-warning":"dd-chip-accent")+" rounded-lg px-2 py-1"}>{change[row.change]}</span>}
        {!cancelled&&<span className="dd-chip rounded-lg px-2 py-1">{row.agendaUrl?"Agenda available":"No agenda confirmed"}</span>}
      </div>
    </div>
    <div>
      <h3 className="text-lg font-bold leading-6">{row.body}</h3>
      {row.label&&<p className={small}>{row.label}</p>}
      {row.change==="moved"&&row.previousDay&&<p className={small}>Previously {date(row.previousDay)} · {time(jurisdiction,row.previousTime)}</p>}
    </div>
    {future&&deadline&&<p className="dd-panel-muted rounded-xl p-3 text-sm font-semibold">
      {localMinute(now,jurisdiction.timeZone)<deadline?"Online comment closes ":"Online comment closed "}{date(deadline.slice(0,10))} · {time(jurisdiction,deadline.slice(11))}. Check the notice for other ways to participate.
    </p>}
    {matches.map(({topic,items})=><section key={topic.id} className="space-y-2 rounded-xl bg-[var(--dd-teal-soft)] p-4">
      <p className="dd-kicker">On the agenda · Related issue</p>
      <h4 className="font-bold">{topic.title}</h4>
      {items.map((i,n)=><div key={n} className="text-sm leading-6">
        <span>{agendaExcerpt(i.title,i.href)}</span>{" "}
        <OfficialLink href={i.href??row.agendaUrl!}>{i.item?"Item "+i.item:"Original item"}</OfficialLink>
      </div>)}
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <Link className={link} href={topicHref(topic)}>Track this issue →</Link>
        {future&&<Link className={link} href={organizeHref(topic)+"#comment"}>Prepare a comment →</Link>}
      </div>
    </section>)}
    {!cancelled&&row.items.length>0&&<details className="text-sm">
      <summary className="flex min-h-10 cursor-pointer items-center gap-2 font-semibold text-[var(--dd-blue)]"><FileText size={16} aria-hidden/>Browse {row.items.length} indexed {row.items.length===1?"item":"items"} ↓</summary>
      <ol className="divide-y divide-[var(--dd-border)]">
        {row.items.map((i,n)=><li key={n} className="py-3 leading-6">
          {i.item&&<strong>{i.item} · </strong>}{agendaExcerpt(i.title,i.href)}{" "}
          <OfficialLink href={i.href??row.agendaUrl!}>{i.page?"Page "+i.page:"Source"}</OfficialLink>
        </li>)}
      </ol>
    </details>}
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--dd-border)] pt-2">
      {row.agendaUrl&&!cancelled&&<OfficialLink href={row.agendaUrl}>Official agenda</OfficialLink>}
      {row.url!==row.agendaUrl&&<OfficialLink href={row.url}>Official listing</OfficialLink>}
      {/^(?:carson|washoe)-nevada-/.test(row.id)&&<span className="text-xs text-[var(--dd-muted)]">Nevada public notice #{row.id.split("-").at(-1)}</span>}
      <span className="text-xs text-[var(--dd-muted)]">Checked {timestamp(jurisdiction).format(Date.parse(row.observedAt))}</span>
    </div>
  </article>;
}

export function SavedNotices({view}:{view:WatchView}){
  if(!view.saved.length)return null;
  return <section className="dd-panel space-y-2 p-5">
    <h2 className="text-lg font-bold">Published dates being rechecked</h2>
    <p className={small}>These dates appeared on official schedules. We check for changes automatically. Until a source confirms them again, they won’t trigger issue alerts.</p>
    <ul className="divide-y divide-[var(--dd-border)]">{view.saved.map(({meeting:m,observedOn})=>
      <li key={m.id} className="py-3 text-sm leading-6">
        <p className="font-semibold">{when(view.region,m)}{m.status==="cancelled"?" · Previously canceled":""}</p>
        <p>{m.body}{m.label?" · "+m.label:""}</p>
        <span className="mr-3 text-[var(--dd-muted)]">Last seen {date(observedOn)}</span>
        <OfficialLink href={m.url}>Official schedule</OfficialLink>
      </li>)}</ul>
  </section>;
}

export function Coverage({view,automatic}:{view:WatchView;automatic?:ReturnType<typeof coverage>}){
  const sources=[...new Set(view.sources)];
  const checks=view.region.channels.map(c=>({...c,seen:c.seen(sources)}));
  return <section className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <span className={(view.overdue||view.stale||view.partial?"dd-chip-warning":"dd-chip-accent")+" rounded-lg px-2 py-1 text-xs font-bold"}>
        {!view.checkedAt?"Awaiting check":view.overdue||view.stale?"Check overdue":view.partial?"Partial coverage":"Calendars checked"}</span>
      <span className={small}>{view.checkedAt?"Last check "+timestamp(view.region).format(Date.parse(view.checkedAt)):"No recent check available"}</span>
    </div>
    <p className={small} data-calendar-status={automatic?.status??"unavailable"}>
      {!automatic?"Automatic check history unavailable.":!automatic.lastAutomatic?"Waiting for the first verified automatic check.":
        <>Last automatic check {timestamp(view.region).format(Date.parse(automatic.lastAutomatic.checkedAt))}.{" "}
          {automatic.status==="overdue"?"The next check is overdue.":automatic.status==="failed"?"The latest attempt failed.":
            automatic.status==="on time"?"Hourly checks are on time.":"Verifying hourly timing."}</>}
    </p>
    <p className={small}>We aim to check official calendars, public notices and agendas every hour for the next 60 days. A check is overdue after 90 minutes. Missing listings can mean a source is unavailable.</p>
    {view.partial&&view.checkedAt&&!view.stale&&checks.some(c=>!c.seen)&&
      <p className={small}>We’re rechecking the {new Intl.ListFormat("en-US").format(checks.filter(c=>!c.seen).map(c=>c.name.toLowerCase()))}.</p>}
    <details><summary className="cursor-pointer text-sm font-semibold text-[var(--dd-blue)]">Official sources and coverage</summary>
      <div className="mt-2 space-y-1 text-sm">
        <p>{view.lastSuccess?"Last successful read "+timestamp(view.region).format(Date.parse(view.lastSuccess))+".":"Waiting for a successful read."}</p>
        <ul className="divide-y divide-[var(--dd-border)]">
          {checks.map(c=><li className="flex flex-wrap items-center justify-between gap-2 py-1" key={c.name}>
            <OfficialLink href={c.url}>{c.name}</OfficialLink>
            <span>{!c.seen?"Rechecking":view.stale?"Earlier check":"Reached"}</span>
          </li>)}
        </ul>
        <p className={small}>{sources.length} source links checked successfully. Each listing links to its official source.</p>
      </div>
    </details>
  </section>;
}
