import Link from "next/link";
import {BookmarkCheck} from "lucide-react";
import {organizeHref} from "@/lib/issue-tracker/organize";
import {trackerViewer} from "@/lib/issue-tracker/follows";
import {getTimeline,unreadEvents} from "@/lib/issue-tracker/timeline";
import {topics,topicHref,communityName} from "@/lib/issue-tracker/topics";

export async function IssueWatch(){
  const viewer=await trackerViewer();
  if(viewer.available&&!viewer.canFollow)return null;
  const saved=topics.filter(t=>viewer.follows[t.id]);
  const entries=await Promise.all(saved.map(async topic=>{
    const timeline=await getTimeline(topic);
    const changes=unreadEvents(timeline,viewer.follows[topic.id]);
    return {topic,changes,agenda:timeline.events.filter(e=>e.kind==="upcoming"),available:timeline.agendasAvailable&&!timeline.watchPartial};
  }));
  const changed=entries.filter(e=>e.changes.length);
  const agenda=entries.flatMap(({topic,agenda,changes})=>agenda.map(event=>({topic,event,unread:changes.includes(event)})))
    .sort((a,b)=>Number(b.unread)-Number(a.unread)||a.event.day!.localeCompare(b.event.day!));
  return <section className="dd-panel scroll-mt-24 space-y-3 rounded-2xl p-4 sm:p-5" id="issue-updates">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-bold"><BookmarkCheck size={19} aria-hidden/>Issues you follow</h2>
      <Link className="text-sm font-semibold text-[var(--dd-blue)]" href={saved.length?"/issues/tracker?view=following":"/issues/tracker"}>
        {saved.length?"View watchlist":"Browse local issues"} →</Link>
    </div>
    {!!agenda.length&&<div className="dd-panel-muted space-y-3 rounded-xl p-3">
      <h3 className="font-bold">On the agenda</h3>
      {agenda.slice(0,12).map(({event,topic,unread})=><div className="space-y-1 text-sm" key={event.token}>
        <p className="font-semibold text-[var(--dd-teal)]">{unread&&"New · "}{communityName(topic)} · <time dateTime={event.day!}>
          {new Date(event.day!).toLocaleDateString("en-US",{timeZone:"UTC",dateStyle:"medium"})}</time></p>
        <p>{event.title}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2 font-semibold text-[var(--dd-blue)]">
          <Link href={organizeHref(topic)+"#comment"}>Plan a comment →</Link>
          {event.href&&<Link href={event.href}>Meeting details →</Link>}
        </div>
      </div>)}
      {agenda.length>12&&<Link href="/issues/tracker?view=following">View all followed issues →</Link>}
    </div>}
    {entries.some(e=>e.available===false)&&<p className="text-sm text-[var(--dd-amber)]">Agenda coverage is incomplete for some followed issues.</p>}
    {!viewer.available?<p role="status">Issue updates are temporarily unavailable.</p>:!changed.length?
      <p className="text-sm text-[var(--dd-muted)]">{saved.length?"No new entries in the records currently available.":"Follow a local issue to see new records here."}</p>:
      <ul className="divide-y divide-[var(--dd-border)]">
        {changed.slice(0,5).map(({topic,changes})=><li key={topic.id}>
          <Link href={topicHref(topic)+"&show=new#timeline"} prefetch={false} className="block space-y-1 py-3 text-sm">
            <p className="font-semibold text-[var(--dd-teal)]">{communityName(topic)} · {changes.length} new or revised</p>
            <h3 className="font-bold text-[var(--dd-blue)]">{topic.title} →</h3>
            <p>{changes[0].title}</p>
          </Link>
        </li>)}
      </ul>}
  </section>;
}
