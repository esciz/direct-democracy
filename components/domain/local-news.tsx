import Link from "next/link";
import { ArrowRight, ArrowUpRight, MessagesSquare, Newspaper, Video } from "lucide-react";
import { isFeature, newsDate, reviewedStory, type Headline } from "@/lib/news/coverage";
import { carsonCenter as story, type NewsQuestion } from "@/lib/news/featured";
import { regionQuery, sourceFor, type NewsRegion } from "@/lib/news/regions";
import type { PublicInterpretation } from "@/lib/news/review";
import { headlineId } from "@/lib/news/screen";
import { topicHref,topicsFor } from "@/lib/issue-tracker/topics";
import { ArticleRecords } from "./news-records";

const link = "inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const button = "inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm";

export function TopicLinks({story:prompt=story}:{story?:NewsQuestion}) {
  return <nav className="flex flex-wrap gap-2" aria-label="Discuss this story">
    <Link href={prompt.discussionHref} className={"dd-button-primary "+button}>
      <MessagesSquare size={17} aria-hidden />Join the discussion
    </Link>
    <Link href={prompt.debateHref} className={"dd-button-secondary "+button}>
      <Video size={17} aria-hidden />See the debate
    </Link>
  </nav>;
}

type PublicStory = {item:Headline;region:NewsRegion;question?:NewsQuestion;interpretation?:PublicInterpretation};

export function publisherLabel(item:Headline) {
  const source=sourceFor(item);
  if (!source) return "Local coverage";
  return source.publisher+" · "+(source.type==="official"?"Official release":"Local reporting");
}

export function articleHref(item:Headline,region:NewsRegion) {
  return "/news/"+headlineId(item)+regionQuery(region);
}

function Summary({brief,compact=false}:{brief:PublicInterpretation;compact?:boolean}) {
  return <div data-reviewed-interpretation className={compact?"space-y-1":"dd-panel space-y-3 rounded-2xl p-5"}>
    <p className="text-sm font-semibold text-[var(--dd-muted)]">
      {brief.assisted?"AI-assisted · ":""}Editor reviewed{!compact && <> · <time dateTime={brief.approvedAt}>{newsDate(brief.approvedAt)}</time></>}
    </p>
    <p className="leading-7">{brief.summary}</p>
    {!compact && <>
      <h2 className="pt-1 text-xl font-bold">Why it matters</h2>
      <p className="leading-7">{brief.impact}</p>
    </>}
  </div>;
}

function TrackIssue({item,communityId}:{item:Headline;communityId:string}) {
  const matches=topicsFor(communityId,item.title);
  if(!matches.length)return null;
  return <div className="flex flex-wrap gap-x-4">{matches.map(t=>
    <Link key={t.id} href={topicHref(t)} className={link} prefetch={false}>Issue timeline · {t.title} <ArrowRight size={16} aria-hidden/></Link>)}</div>;
}

export function NewsTile({item,region,question,interpretation}:PublicStory) {
  const feature=region.communityId===story.communityId && isFeature(item);
  return <article data-local-story={item.sourceUrl} data-news-region={region.communityId}
    className="dd-panel min-w-0 space-y-3 rounded-2xl p-5 text-[var(--dd-text)] [overflow-wrap:anywhere] sm:p-6">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <p className="dd-kicker inline-flex items-center gap-2"><Newspaper size={16} aria-hidden />{region.name} · {item.category}</p>
      <p className="text-sm text-[var(--dd-muted)]">{publisherLabel(item)} · <time dateTime={item.publishedAt}>{newsDate(item.publishedAt)}</time></p>
    </div>
    <h2 className="text-xl font-bold leading-tight tracking-tight sm:text-2xl">
      {feature ? <Link className="hover:underline" href={story.storyHref}>{item.title}</Link> :
        <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">{item.title} ↗</a>}
    </h2>
    {interpretation && <Summary brief={interpretation} compact/>}
    {!feature && <>
      <Link className={link} href={articleHref(item,region)}>{interpretation?"Why it matters and public records":"Check public records"} <ArrowRight size={16} aria-hidden/></Link>
      {question && <><p className="font-semibold">{question.question}</p><TopicLinks story={question}/></>}
    </>}
    {feature && <>
      {!interpretation && <p className="max-w-3xl text-sm leading-6 sm:text-base">eBay says the proposed 24.9-megawatt facility would use air to cool a closed loop. It also plans to help pay for a municipal water tank. What should residents be able to verify?</p>}
      <div className="flex flex-wrap gap-x-5">
        <Link className={link} href={story.storyHref}>What’s proposed <ArrowRight size={16} aria-hidden /></Link>
        <a className={link} href={story.sourceUrl} target="_blank" rel="noopener noreferrer">Read Carson Now <ArrowUpRight size={16} aria-hidden /></a>
      </div>
      <TopicLinks/>
    </>}
    <TrackIssue item={item} communityId={region.communityId}/>
  </article>;
}

export function CivicArticle({item,region,question,interpretation}:PublicStory) {
  return <article className="mx-auto max-w-3xl space-y-5 pb-10 text-[var(--dd-text)]" data-story={headlineId(item)}>
    <Link href={"/news?communityId="+encodeURIComponent(region.communityId)} className={link}>← {region.name} news</Link>
    <header className="space-y-3">
      <p className="dd-kicker">{region.name} · {item.category}</p>
      <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{item.title}</h1>
      <p className="text-sm text-[var(--dd-muted)]">{publisherLabel(item)} · <time dateTime={item.publishedAt}>{newsDate(item.publishedAt)}</time></p>
      <a className={link} href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{sourceFor(item)?.type==="official"?"Read the official release":"Read the original reporting"} <ArrowUpRight size={16} aria-hidden/></a>
    </header>
    {interpretation && <Summary brief={interpretation}/>}
    <TrackIssue item={item} communityId={region.communityId}/>
    <ArticleRecords item={item} communityId={region.communityId}/>
    {question && <section className="dd-panel space-y-4 rounded-2xl p-5">
      <p className="dd-kicker">Public discussion</p>
      <h2 className="text-xl font-bold leading-snug">{question.question}</h2>
      <h3 className="font-bold">Editorial context</h3>
      <p className="leading-7">{question.context}</p>
      <TopicLinks story={question}/>
    </section>}
  </article>;
}

export function DataCenterArticle({interpretation}:{interpretation?:PublicInterpretation}) {
  return <article className="mx-auto max-w-3xl space-y-5 pb-10 text-[var(--dd-text)]" data-story={story.slug}>
    <Link href={"/news?communityId="+story.communityId} className={link}>← Carson City news</Link>
    <header className="space-y-3">
      <p className="dd-kicker">Carson City · Development · Proposal</p>
      <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{story.title}</h1>
      <p className="text-sm text-[var(--dd-muted)]">Based on reporting by Jeff Munson in Carson Now · <time dateTime={story.publishedAt}>{newsDate(story.publishedAt)}</time></p>
      <p className="text-lg leading-8">eBay and Mayor Lori Bagwell announced plans on December 18 for a facility serving eBay’s own marketplace. The company is aiming to start construction in early 2027, subject to approvals.</p>
    </header>
    {interpretation && <Summary brief={interpretation}/>}
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {[
        ["24.9 MW","Initial power capacity"],
        ["3 million gallons","Proposed city storage tank"],
        ["Early 2029","Target for first operations"],
      ].map(([value,label])=><div className="dd-panel flex flex-col-reverse gap-1 rounded-2xl p-4" key={label}>
        <dt className="text-sm leading-5 text-[var(--dd-muted)]">{label}</dt><dd className="text-xl font-bold text-[var(--dd-teal)]">{value}</dd>
      </div>)}
    </dl>
    <section className="space-y-3 leading-7">
      <h2 className="text-xl font-bold">What does “waterless” mean here?</h2>
      <p>In <a className="font-semibold text-[var(--dd-blue)] underline" href={story.primaryUrl}>eBay’s description</a>, the cooling system recirculates fluid and releases heat into the air. It would avoid routine evaporative cooling. Filling and servicing the system, restrooms and fire protection would still require water.</p>
      <p>eBay says it will help fund water and sewer improvements along the corridor. The proposed tank would serve the municipal system. The company says the tank would supply no cooling water to the facility.</p>
      <h2 className="pt-1 text-xl font-bold">What’s on file at the site?</h2>
      <p><a className="font-semibold text-[var(--dd-blue)] underline" href={story.sourceUrl}>Carson Now</a> identifies 8013 US 50 East. The city’s <a className="font-semibold text-[var(--dd-blue)] underline" href="https://carsoncitynv-energovweb.tylerhost.net/apps/selfservice/#/plan/647e2e42-bc98-42f1-9835-97e092b1660c">Major Project Review MPR-2026-0075</a> at that address names Ellis Partners. This preliminary review alone doesn’t establish which permits eBay has secured.</p>
      <h2 className="pt-1 text-xl font-bold">What residents can check next</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>Which costs would eBay cover, and what share would fall to other utility customers?</li>
        <li>How much electricity and water would the site actually use? What would neighbors hear during peak cooling hours?</li>
        <li>Which permit conditions, invoices and monitoring reports will be public?</li>
      </ul>
      <p className="text-sm leading-6 text-[var(--dd-muted)]">These are announced plans. The sources below do not establish a final approval, a city payment or measured utility use.</p>
    </section>
    <TrackIssue item={reviewedStory} communityId={story.communityId}/>
    <ArticleRecords item={reviewedStory} communityId={story.communityId}/>
    <section className="dd-panel space-y-4 rounded-2xl p-5">
      <p className="dd-kicker">Public discussion</p>
      <h2 className="text-xl font-bold leading-snug">{story.question}</h2>
      <TopicLinks/>
    </section>
    <section className="space-y-1 border-t border-[var(--dd-border)] pt-4">
      <h2 className="font-bold">Sources</h2>
      <div><a className={link} href={story.sourceUrl} target="_blank" rel="noopener noreferrer">Carson Now · Local reporting, December 20 ↗</a></div>
      <div><a className={link} href={story.primaryUrl} target="_blank" rel="noopener noreferrer">eBay · Company announcement, December 18 ↗</a></div>
      <Link className={link} href="/records/supply?topic=nevada-minutes&ref=Carson%20City%20eBay%20data%20center">Have a city meeting record? Share it for review →</Link>
    </section>
  </article>;
}
