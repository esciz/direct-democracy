import Link from "next/link";
import {BookmarkCheck} from "lucide-react";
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
    return {topic,changes};
  }));
  const changed=entries.filter(e=>e.changes.length);
  return <section className="dd-panel space-y-3 rounded-2xl p-4 sm:p-5" id="issue-updates">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-bold"><BookmarkCheck size={19} aria-hidden/>Issues you follow</h2>
      <Link className="text-sm font-semibold text-[var(--dd-blue)]" href={saved.length?"/issues/tracker?view=following":"/issues/tracker"}>
        {saved.length?"View watchlist":"Browse local issues"} →</Link>
    </div>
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
