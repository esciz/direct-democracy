import Link from "next/link";
import { NewsRecords } from "@/components/domain/news-records";
import { newsDate } from "@/lib/news/coverage";
import { readEdition } from "@/lib/news/read-edition";
import { newsQueue, type NewsEntry } from "@/lib/news/queue";
import { readDrafts } from "@/lib/news/read-drafts";
import { model } from "@/lib/news/interpretation";
import { regions,regionFor,defaultRegion,regionQuery,sourceFor } from "@/lib/news/regions";
import { emptyLedger, isFresh, ledgerFor } from "@/lib/news/review";
import { readCollection } from "@/lib/participation/storage";
import { newsReviewer } from "./access";
import { reviewNews } from "./actions";

export const dynamic="force-dynamic";
export const metadata={title:"News and debate review",robots:{index:false,follow:false}};
const tabs={suggested:"Suggested",other:"Other headlines",interpreted:"Explained",published:"Published",skipped:"Skipped",withdrawn:"Withdrawn"};
const link="inline-flex min-h-10 items-center text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const secondary="dd-button-secondary inline-flex min-h-10 items-center px-4 py-2 text-sm";
const field="dd-input mt-1 w-full px-3 py-2 font-normal";
const muted="text-sm leading-6 text-[var(--dd-muted)]";

function ReviewCard({entry,fresh}:{entry:NewsEntry;fresh:boolean}) {
  const {id,item,research,lead,prompt,status,existing,at,region,ai,interpretation}=entry;
  const source=sourceFor(item,region);
  const reviewed=status==="interpreted";
  const identifiers=<><input type="hidden" name="communityId" value={region.communityId}/><input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={entry.version}/></>;
  const formId="review-"+id;
  return <article className="dd-panel space-y-4 rounded-2xl p-4 sm:p-6 [overflow-wrap:anywhere]">
    <header className="space-y-2">
      <p className="dd-kicker">{region.name} · {item.category}</p>
      <h2 className="text-xl font-bold leading-tight sm:text-2xl">{item.title}</h2>
      <p className={muted}>{source?.publisher} · {source?.type==="official"?"Official announcement":"Reporting"} · {newsDate(item.publishedAt)}{at && " · Reviewed "+newsDate(at)}</p>
      <div className="flex flex-wrap gap-x-5">
        <a className={link} href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Read original source ↗</a>
        {status!=="withdrawn" && <Link className={link} href={"/news/"+id+regionQuery(region)}>Open public coverage →</Link>}
      </div>
    </header>
    {entry.excerpt && <details className={muted}><summary className="cursor-pointer font-semibold">Check the publisher’s excerpt</summary>
      <blockquote className="mt-2 border-l-2 pl-3">{entry.excerpt}</blockquote>
    </details>}
    {ai && !prompt && <aside className="dd-panel-muted space-y-2 rounded-xl p-4 text-sm leading-6">
      <p className="dd-kicker">Private AI draft · {ai.choice==="debate"?"Debate suggested":"Monitor"}</p>
      <p>{ai.summary}</p><p><b>Why it matters</b> · {ai.impact}</p>
      <p><b>Check next</b> · {ai.check}</p>
      <p className={muted}>{model} · {newsDate(ai.at)} · Based on the headline and excerpt. Verify scope, dates and amounts against the original.</p>
    </aside>}
    {!ai && !prompt && <p className={muted}>No validated AI draft. Review the source and edit the rule-based suggestion.</p>}
    {interpretation && <p className={muted}>Reviewed context · {interpretation.summary} {interpretation.impact}</p>}
    {!prompt && <ul className="list-disc space-y-1 pl-5 text-sm">{lead.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
    <NewsRecords research={research} communityId={region.communityId}/>
    {reviewed && <form action={reviewNews} className="space-y-2 text-sm">{identifiers}
      <label className="flex items-center gap-2"><input type="checkbox" required name="confirm" value="yes"/> Hide this interpretation from the news page.</label>
      <button className={secondary} name="decision" value="withdrawn">Withdraw interpretation</button>
    </form>}
    {prompt ? <>
      <p className="font-bold">{prompt.question}</p>
      <p className={muted}>{status==="withdrawn"?"Withdrawn from the discussion and video boards.":existing?
        "This original feature is managed in the site’s editorial files.":"This question is on the public discussion and video boards."}</p>
      {status==="published" && !existing && <details>
        <summary className={link+" cursor-pointer"}>Withdraw question</summary>
        <form className="space-y-3 text-sm" action={reviewNews}>
          {identifiers}
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="confirm" value="yes" required/>
            Hide the question, related interpretation and public discussion. This keeps the responses on file. Uploaded videos are managed separately.</label>
          <button className={secondary} name="decision" value="withdrawn">Confirm withdrawal</button>
        </form>
      </details>}
    </> : fresh && entry.ready ? <div className="space-y-3">
      {!reviewed && <details><summary className="cursor-pointer font-semibold">Review the explanation without opening a debate</summary>
        <form className="mt-3 space-y-3 text-sm" action={reviewNews}>{identifiers}
          <label className="block">What happened<textarea className={field} name="summary" minLength={20} maxLength={460} rows={4} required defaultValue={ai?.summary}/></label>
          <label className="block">Why it matters<textarea className={field} name="impact" minLength={12} maxLength={360} rows={3} required defaultValue={ai?.impact}/></label>
          <label className="flex items-start gap-2"><input type="checkbox" name="confirm" value="yes" required/>I verified the original and edited this explanation for publication.</label>
          <button className={secondary} name="decision" value="interpreted">Publish reviewed explanation only</button>
        </form>
      </details>}
      <details open={status==="suggested"}>
        <summary className="cursor-pointer font-semibold">Review a draft question</summary>
        <form className="mt-3 space-y-4 text-sm font-semibold" id={formId} action={reviewNews}>
          <input type="hidden" name="communityId" value={region.communityId}/><input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={entry.promotionVersion}/>
          <p className={muted}>Private {ai?.choice==="debate"?"AI":"rule-based"} suggestion. Check the source and make sure both positions answer the same question.</p>
          {!reviewed && ai && <details className="space-y-2"><summary className="cursor-pointer">Include a reviewed explanation on the news page</summary>
            <label className="block">What happened<textarea className={field} name="summary" rows={3} defaultValue={ai.summary} maxLength={460}/></label>
            <label className="block">Why it matters<textarea className={field} name="impact" rows={3} defaultValue={ai.impact} maxLength={360}/></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="includeSummary" value="yes"/>Publish this explanation with the question.</label>
          </details>}
          <label className="block">Public question
            <textarea className={field} name="question" rows={2} minLength={8} maxLength={140} required defaultValue={lead.draft.question}/>
          </label>
          <label className="block">What’s at stake
            <textarea className={field} name="context" rows={4} required minLength={20} maxLength={700} defaultValue={lead.draft.context}/>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Position A<input className={field} name="sideA" minLength={2} maxLength={48} required defaultValue={lead.draft.sideA}/></label>
            <label>Position B<input className={field} name="sideB" minLength={2} maxLength={48} required defaultValue={lead.draft.sideB}/></label>
          </div>
          <label className="flex items-start gap-2 font-normal leading-6">
            <input type="checkbox" className="mt-1" name="confirm" value="yes" required/>
            I checked the original reporting and records. This question is ready for the public text and video boards.
          </label>
          <button className="dd-button-primary inline-flex min-h-11 items-center px-4 py-2" name="decision" value="published">Publish reviewed question</button>
        </form>
      </details>
      {!reviewed && status!=="skipped" && <form action={reviewNews}>{identifiers}
        <button className={secondary} name="decision" value="skipped">Skip this headline</button>
      </form>}
    </div> : <p className={muted}>This source is unavailable, changed or overdue. Review its current version before taking further action.</p>}
  </article>;
}

export default async function NewsReview({searchParams}:{searchParams:Promise<{communityId?:string;view?:string;result?:string;page?:string}>}) {
  await newsReviewer();
  const params=await searchParams;
  const region=params.communityId===undefined?defaultRegion:regionFor(params.communityId);
  if(!region) return <p>Choose a registered news community.</p>;
  const base="/admin/news-review?communityId="+region.communityId;
  const [edition,ledger,drafts]=await Promise.all([readEdition(region.communityId),readCollection(ledgerFor(region),emptyLedger).catch(()=>null),readDrafts(region)]);
  if (!ledger) return <p role="alert">The private review history is unavailable. Reload before making changes.</p>;
  const entries=await newsQueue(edition,ledger,Date.now(),region,drafts);
  const view=Object.keys(tabs).find(k=>k===params.view)??"suggested";
  const rows=entries.filter(e=>e.status===view);
  const pages=Math.max(1,Math.ceil(rows.length/8));
  const page=Math.min(pages,Math.max(1,parseInt(params.page??"1",10)||1));
  const fresh=isFresh(edition);
  return <div className="mx-auto max-w-4xl space-y-5 pb-10 text-[var(--dd-text)]">
    <header className="space-y-2">
      <p className="dd-kicker">{region.name} · Private editorial review</p>
      <h1 className="dd-title">News and debate review</h1>
      <nav className="flex flex-wrap gap-2" aria-label="News community">{regions.map(r=><Link key={r.communityId} className={secondary} aria-current={region===r?"page":undefined} href={"/admin/news-review?communityId="+r.communityId}>{r.name}</Link>)}</nav>
      <p>Local proposals and decisions appear here for review. Only approved questions appear on the boards.</p>
      <p className={muted}>{edition?"Headlines checked "+newsDate(edition.checkedAt)+(edition.sources.length<region.sources.length?" · Partial coverage":""):"Headlines unavailable"}
        {!fresh?" · New approvals paused until the next successful refresh":""}</p>
    </header>
    <p className={muted}>{entries.filter(e=>e.ai && !e.prompt).length} current AI drafts · Only checked editorial text is public. Opening this page never runs the model.</p>
    {params.result==="saved" && <p role="status">Review saved.</p>}
    {params.result==="error" && <p role="alert">Couldn’t confirm this change. Check the latest source, evidence and published questions, then review again.</p>}
    <nav className="flex flex-wrap gap-2" aria-label="Review status">
      {Object.entries(tabs).map(([key,label])=><Link key={key} href={base+"&view="+key}
        aria-current={key===view?"page":undefined} className={(key===view?"dd-button-primary":"dd-button-secondary")+" inline-flex min-h-10 items-center px-3 py-2 text-sm"}>
        {label} · {entries.filter(e=>e.status===key).length}
      </Link>)}
    </nav>
    {!rows.length && <p className="dd-panel rounded-xl p-5">{view==="suggested"?
      "No new debate suggestions. You can review routine coverage under Other headlines.":"No items in this view."}</p>}
    {rows.slice((page-1)*8,page*8).map(entry=><ReviewCard key={entry.id} entry={entry} fresh={fresh}/>)}
    {pages>1 && <div className="flex items-center justify-between gap-4">
      {page>1 && <Link className={link} href={base+"&view="+view+"&page="+(page-1)}>← Previous</Link>}
      <span>Page {page} of {pages}</span>
      {page<pages && <Link className={link} href={base+"&view="+view+"&page="+(page+1)}>Next →</Link>}
    </div>}
  </div>;
}
