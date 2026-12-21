import Link from "next/link";
import {ArrowUpRight,CalendarClock,FileText} from "lucide-react";
import {CIVIC_EVENT_TIME_ZONE} from "@/lib/events/lifecycle";
import {topics,topicHref} from "@/lib/issue-tracker/topics";
import {organizeHref} from "@/lib/issue-tracker/organize";
import {agendaExcerpt} from "@/lib/meeting-watch/summary";
import {actionItem} from "@/lib/issue-tracker/meetings";
import {beforeStart,localMinute,type Notice} from "@/lib/meeting-watch/edition";
import type {WatchMeeting} from "@/lib/meeting-watch/types";
import type {WatchView} from "@/lib/meeting-watch/read";
import {publisher,cityCalendar} from "@/lib/meeting-watch/carson-policy";
import {calendar,speak,rss,county,api} from "@/lib/meeting-watch/washoe-policy";
import {watchHref} from "@/lib/meeting-watch/registry";

const link="inline-flex items-center gap-1 py-1 text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const small="text-sm leading-6 text-[var(--dd-muted)]";
const label=new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const timestamp=new Intl.DateTimeFormat("en-US",{timeZone:CIVIC_EVENT_TIME_ZONE,month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const date=(day:string)=>label.format(Date.parse(day));
const time=(t?:string)=>t?((Number(t.slice(0,2))+11)%12+1)+t.slice(2)+(t<"12:00"?" AM":" PM")+" PT":"Time pending";
const when=(m:WatchMeeting)=>date(m.day)+" · "+time(m.time);
const change={new:"New to watch",posted:"Agenda posted",revised:"Updated listing",moved:"Schedule changed",cancelled:"Canceled",restored:"Back on calendar"};
export const upcoming=(view:WatchView,now:number)=>view.current.filter(m=>m.status!=="cancelled"&&beforeStart(m,now));

export function WatchSummary({view,now}:{view:WatchView;now:number}){
  const next=upcoming(view,now)[0],href=watchHref(view.region.id);
  return <section className="dd-panel flex min-w-0 flex-wrap items-center justify-between gap-3 p-4 sm:p-5" aria-label={view.region.name+" meeting watch"}>
    <div className="min-w-0 flex-1 basis-64 space-y-1">
      <p className="dd-kicker inline-flex items-center gap-2"><CalendarClock size={16} aria-hidden/>{view.region.name} · Meeting watch</p>
      {next?<><h2 className="font-bold">{next.body}</h2>
        <p className={small}>{when(next)} · {next.agendaUrl?"Agenda posted":"Agenda pending"}</p></>:
        <h2 className="font-bold">{view.saved.length?view.saved.length+" earlier calendar listings to confirm":view.stale||view.partial?"Some dates need confirmation.":"No upcoming dates found in the calendars checked."}</h2>}
      <p className={small}>{view.lastSuccess?"Last successful read "+timestamp.format(Date.parse(view.lastSuccess))+". ":""}
        {(view.stale||view.partial)&&"Coverage is incomplete."}</p>
    </div>
    <Link className="dd-button-secondary inline-flex min-h-11 items-center px-4 text-sm" href={href}>View dates and agendas →</Link>
  </section>;
}

function OfficialLink({href,children}:{href:string;children:string}){
  return <a href={href} className={link} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={15} aria-hidden/></a>;
}

export function NoticeCard({row,region,now}:{row:Notice;region:string;now:number}){
  const cancelled=row.status==="cancelled",future=!cancelled&&beforeStart(row,now);
  const matches=cancelled?[]:topics.filter(t=>t.communityId===region).flatMap(t=>{
    const items=row.items.filter(i=>actionItem(t,i.title));
    return items.length?[{topic:t,items}]:[];
  });
  const recent=now-Date.parse(row.changedAt)<48*3600_000;
  const deadline=row.commentClose;
  return <article className="dd-panel scroll-mt-24 space-y-3 p-4 sm:p-5" id={"notice-"+row.id} data-meeting={row.id}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <time dateTime={row.day} className="font-semibold text-[var(--dd-teal)]">{when(row)}</time>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {(cancelled||row.change==="moved"||recent&&(row.change!=="new"||future))&&
          <span className={(cancelled?"dd-chip-warning":"dd-chip-accent")+" rounded-lg px-2 py-1"}>{change[row.change]}</span>}
        {!cancelled&&<span className="dd-chip rounded-lg px-2 py-1">{row.agendaUrl?"Agenda available":"No agenda confirmed"}</span>}
      </div>
    </div>
    <div>
      <h3 className="text-lg font-bold leading-6">{row.body}</h3>
      {row.label&&<p className={small}>{row.label}</p>}
      {row.change==="moved"&&row.previousDay&&<p className={small}>Previously {date(row.previousDay)} · {time(row.previousTime)}</p>}
    </div>
    {future&&deadline&&<p className="dd-panel-muted rounded-xl p-3 text-sm font-semibold">
      {localMinute(now)<deadline?"Online comment closes ":"Online comment closed "}{date(deadline.slice(0,10))} · {time(deadline.slice(11))}. Check the notice for other ways to participate.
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
      <span className="text-xs text-[var(--dd-muted)]">Checked {timestamp.format(Date.parse(row.observedAt))}</span>
    </div>
  </article>;
}

export function SavedNotices({view}:{view:WatchView}){
  if(!view.saved.length)return null;
  return <section className="dd-panel space-y-2 p-5">
    <h2 className="text-lg font-bold">Dates to confirm</h2>
    <p className={small}>These dates came from earlier checks. Confirm them with the host before making plans. They do not trigger issue alerts.</p>
    <ul className="divide-y divide-[var(--dd-border)]">{view.saved.map(({meeting:m,observedOn})=>
      <li key={m.id} className="py-3 text-sm leading-6">
        <p className="font-semibold">{when(m)}{m.status==="cancelled"?" · Previously canceled":""}</p>
        <p>{m.body}{m.label?" · "+m.label:""}</p>
        <span className="mr-3 text-[var(--dd-muted)]">Last seen {date(observedOn)}</span>
        <OfficialLink href={m.url}>Check with host</OfficialLink>
      </li>)}</ul>
  </section>;
}

export function Coverage({view}:{view:WatchView}){
  const sources=[...new Set(view.sources)];
  const checks=view.region.id==="carson-city"?[
    {name:"City calendar",url:cityCalendar,seen:sources.includes(cityCalendar)},
    {name:"Meeting agendas",url:publisher,seen:sources.includes(publisher)},
  ]:[
    {name:"Commission calendar",url:calendar,seen:sources.includes(calendar)},
    {name:"Public comment portal",url:speak,seen:sources.includes(speak)},
    {name:"Commission notices",url:county,seen:sources.includes(rss)||sources.includes(county)},
    {name:"County meeting data",url:api,seen:sources.includes(api)},
  ];
  return <section className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <span className={(view.stale||view.partial?"dd-chip-warning":"dd-chip-accent")+" rounded-lg px-2 py-1 text-xs font-bold"}>
        {!view.checkedAt?"Awaiting check":view.stale?"Check overdue":view.partial?"Partial coverage":"Calendars checked"}</span>
      <span className={small}>{view.checkedAt?"Last check "+timestamp.format(Date.parse(view.checkedAt)):"No recent check available"}</span>
    </div>
    <p className={small}>Scheduled hourly. This watch looks up to 60 days ahead. A missing date or item can mean the source was unavailable. Confirm plans and comment deadlines with the host.</p>
    {view.partial&&view.checkedAt&&!view.stale&&checks.some(c=>!c.seen)&&
      <p className={small}>The latest check could not verify the {checks.filter(c=>!c.seen).map(c=>c.name.toLowerCase()).join(", ")}.</p>}
    <details><summary className="cursor-pointer text-sm font-semibold text-[var(--dd-blue)]">Official sources and coverage</summary>
      <div className="mt-2 space-y-1 text-sm">
        <p>{view.lastSuccess?"Last successful read "+timestamp.format(Date.parse(view.lastSuccess))+".":"Waiting for a successful read."}</p>
        <ul className="divide-y divide-[var(--dd-border)]">
          {checks.map(c=><li className="flex flex-wrap items-center justify-between gap-2 py-1" key={c.name}>
            <OfficialLink href={c.url}>{c.name}</OfficialLink>
            <span>{!c.seen?"Unconfirmed":view.stale?"Earlier check":"Reached"}</span>
          </li>)}
        </ul>
        <p className={small}>{sources.length} source links checked successfully. Each listing links to its official source.</p>
      </div>
    </details>
  </section>;
}
