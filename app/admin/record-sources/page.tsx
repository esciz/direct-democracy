import Link from "next/link";
import { requireAdminPage } from "@/lib/admin/permissions";
import { privateSuggestions, publicDocumentUrl, type Suggestion } from "@/lib/records/source-inbox";
import { isTopic, sourceTopics, topicIds, type SourceTopic } from "@/lib/records/source-topics";
import { requirePrivateReviewer } from "./access";
import { reviewRecord } from "./actions";

export const dynamic = "force-dynamic";
const primary = "dd-button-primary inline-flex items-center px-4 py-2";
const secondary = "dd-button-secondary inline-flex items-center px-4 py-2";
const input = "dd-input block w-full px-3 py-2";
const muted = "text-sm leading-6 text-[color:var(--dd-muted)]";
function Review({topic,item}:{topic:SourceTopic;item:Suggestion}) {
  const url = publicDocumentUrl(item.original.url);
  const ids = <><input type="hidden" name="topic" value={topic}/><input type="hidden" name="id" value={item.id}/></>;
  return <article className="dd-panel space-y-3 rounded-2xl p-5 [overflow-wrap:anywhere]">
    <div>
      <p className="dd-kicker">{item.submitted.slice(0,10)} · {item.withdrawn?.status ?? item.decision?.status ?? "Pending"}</p>
      <h2 className="mt-2 text-lg font-semibold">{item.original.reference}</h2>
    </div>
    <p>{item.original.note}</p>
    <div className="dd-panel-muted rounded-xl p-3">
      <p className={muted}>Unverified link from a visitor</p>
      {url && <a href={url} rel="noopener noreferrer nofollow" target="_blank" className="text-sm text-[color:var(--dd-blue)] underline">{url}</a>}
    </div>
    {!item.decision ? <>
      <details>
        <summary className="cursor-pointer py-2 font-semibold">Add a verified finding</summary>
        <form action={reviewRecord} className="mt-2 space-y-4">
          {ids}
          <input type="hidden" name="status" value="published"/>
          <p className={muted}>Use the issuing agency’s public copy. Check the exact record, date, amendments and page. State what it establishes and what remains uncertain. Leave private details out.</p>
          <label className="block">Public record title or number<input className={input} name="reference" minLength={2} maxLength={140} required/></label>
          <label className="block">Verified public source<input className={input} type="url" name="url" placeholder="https://" maxLength={1500} required/></label>
          <label className="block">Public explanation<textarea className={input} name="note" rows={3} minLength={10} maxLength={600} required/></label>
          <label className="flex items-start gap-2"><input type="checkbox" required name="verified" value="yes" className="mt-1"/>
            I checked this evidence against the original record. The explanation and link are safe to publish.</label>
          <button className={primary}>Publish reviewed finding</button>
        </form>
      </details>
      <form action={reviewRecord}>{ids}<button className={secondary} name="status" value="dismissed">Close without publishing</button></form>
    </> : item.decision.status==="published" && <>
      <p className="font-semibold">{item.decision.finding.reference} · {item.decision.at.slice(0,10)}</p>
      <p>{item.decision.finding.note}</p>
      <p className={muted}>{item.decision.finding.url}</p>
      {!item.withdrawn && <form action={reviewRecord}>{ids}<button className={secondary} name="status" value="withdrawn">Withdraw finding</button></form>}
    </>}
  </article>;
}

export default async function RecordSources({searchParams}:{searchParams:Promise<{topic?:string;result?:string;page?:string;view?:string}>}) {
  await requireAdminPage("review.approve");
  await requirePrivateReviewer();
  const params=await searchParams;
  const groups=await Promise.all(topicIds.map(async topic=>{
    const items=await privateSuggestions(topic).catch(()=>null);
    return {topic,items,pending:items?.filter(r=>!r.decision).length};
  }));
  const current=groups.find(g=>isTopic(params.topic)&&g.topic===params.topic) ?? groups.find(g=>g.pending) ?? groups[0];
  const {topic,items}=current;
  const reviewed=params.view==="reviewed";
  const queue=items?.filter(r=>!!r.decision===reviewed) ?? [];
  if (reviewed) queue.reverse();
  const pages=Math.max(1,Math.ceil(queue.length/20));
  const page=Math.min(pages,Math.max(1,parseInt(params.page??"1",10)||1));
  const base="/admin/record-sources?topic="+topic;
  const view=base+(reviewed?"&view=reviewed":"");
  return <div className="mx-auto max-w-4xl space-y-4 pb-10">
    <p className="dd-kicker">Private review queue</p>
    <h1 className="dd-title">Record corrections</h1>
    <p className={muted}>Submissions are private. Only your verified explanation, reference, source and review date appear publicly. Data releases continue independently.</p>
    <nav className="flex flex-wrap gap-2 text-sm" aria-label="Collections with pending counts">
      {groups.map(g=><Link key={g.topic} prefetch={false} href={"/admin/record-sources?topic="+g.topic}
        aria-current={topic===g.topic?"page":undefined} className={g.topic===topic?primary:secondary}>
        {sourceTopics[g.topic].name} · {g.pending??"unavailable"}
      </Link>)}
    </nav>
    <div className="flex flex-wrap gap-2">
      <Link href={base} className={reviewed?secondary:primary}>Pending</Link>
      <Link href={base+"&view=reviewed"} className={reviewed?primary:secondary}>Reviewed</Link>
      <Link className={secondary} href={sourceTopics[topic].href}>View public records →</Link>
    </div>
    {params.result==="saved" && <p role="status">Review saved.</p>}
    {params.result==="error" && <p role="alert">We couldn’t confirm the update. Check the fields and the current review status.</p>}
    {!items ? <p role="alert">This queue is temporarily unavailable. Please try again.</p> :
      !queue.length ? <p>No {reviewed?"reviewed":"pending"} sources for this collection.</p> :
      queue.slice((page-1)*20,page*20).map(item=><Review key={item.id} topic={topic} item={item}/>)}
    {pages>1 && <nav className="flex gap-4">
      {page>1 && <Link href={view+"&page="+(page-1)}>Previous</Link>} {page} of {pages}
      {page<pages && <Link href={view+"&page="+(page+1)}>Next</Link>}
    </nav>}
  </div>;
}
