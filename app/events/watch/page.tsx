import Link from "next/link";
import {notFound} from "next/navigation";
import {Coverage,NoticeCard,SavedNotices,upcoming} from "@/components/domain/meeting-watch";
import {readHistory} from "@/lib/meeting-watch/receipts";
import {coverage} from "@/lib/meeting-watch/reliability";
import {readWatch} from "@/lib/meeting-watch/read";
import {watchHref,watches} from "@/lib/meeting-watch/registry";
import {beforeStart} from "@/lib/meeting-watch/edition";
import {trackerHref} from "@/lib/issue-tracker/topics";

export const dynamic="force-dynamic";
export const metadata={title:"Meeting watch | Direct Your Democracy"};
export default async function MeetingWatch({searchParams}:{searchParams:Promise<{communityId?:string;meeting?:string}>}){
  const query=await searchParams,now=Date.now();
  const [view,history]=await Promise.all([readWatch(query.communityId??watches[0].id,now),readHistory().catch(()=>null)]);
  if(!view)notFound();
  const {region}=view;
  const next=upcoming(view,now);
  const changes=view.current.filter(m=>m.status==="cancelled");
  const recent=view.current.filter(m=>m.status!=="cancelled"&&!beforeStart(m,now,region.timeZone)).reverse();
  const rows=(items:typeof next)=>items.map(row=><NoticeCard row={row} key={row.id} region={region.id} now={now}/>);
  return <div data-meeting-watch={region.id} className="mx-auto max-w-4xl space-y-6 py-5 pb-16 text-[var(--dd-text)] [overflow-wrap:anywhere]">
    <nav className="flex flex-wrap justify-between gap-3 text-sm font-semibold text-[var(--dd-blue)]">
      <Link href={"/events?source=official&communityId="+region.id}>← Browse meetings</Link>
      <Link href={trackerHref(region.id)}>Follow local issues →</Link>
    </nav>
    <header className="space-y-3">
      <p className="dd-kicker">{region.name} · Public meetings</p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Meeting watch</h1>
      <p className="max-w-2xl leading-6 text-[var(--dd-secondary)]">See new dates, agenda items and schedule changes. Follow an issue for in-app alerts when a matching action appears.</p>
      <nav className="flex flex-wrap gap-2" aria-label="Meeting watch communities">
        {watches.map(w=><Link key={w.id} href={watchHref(w.id)} aria-current={w.id===region.id?"page":undefined}
          className={(w.id===region.id?"dd-button-primary":"dd-button-secondary")+" inline-flex min-h-11 items-center px-4 text-sm"}>{w.name}</Link>)}
      </nav>
    </header>
    <Coverage view={view} automatic={history?coverage(region.id,history,Date.now()):undefined}/>
    {query.meeting&&!view.current.some(m=>m.id===query.meeting)&&<p role="status" className="dd-chip-warning rounded-xl p-4">This listing was unavailable in the latest check. We’ll check it again automatically.</p>}
    {!!changes.length&&<section className="space-y-3"><h2 className="text-xl font-bold">Cancellations</h2>{rows(changes)}</section>}
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Upcoming meetings</h2>
      {next.length?rows(next):<div className="dd-panel p-5">No upcoming meetings appeared in the latest check.{" "}
        <a className="font-semibold text-[var(--dd-blue)]" href={region.calendar} target="_blank" rel="noreferrer">Official calendar ↗</a></div>}
    </section>
    <SavedNotices view={view}/>
    {!!recent.length&&<section className="space-y-3" id="recent">
      <h2 className="text-xl font-bold">Started or recently held</h2>
      <p className="text-sm text-[var(--dd-muted)]">Agendas show proposals. Check the minutes for decisions and individual votes.</p>
      {rows(recent)}
    </section>}
  </div>;
}
