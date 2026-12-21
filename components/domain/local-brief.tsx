import Link from "next/link";
import { Suspense } from "react";
import { readLocalNews } from "@/lib/news/read-edition";
import { feedStories, isCarson, isFeature, newsDate } from "@/lib/news/coverage";
import { carsonCenter } from "@/lib/news/featured";
import { ArrowRight, ArrowUpRight, ChevronRight, Files, History, Wallet } from "lucide-react";
import { briefDate, localBrief } from "@/lib/community/local-brief";
import { money } from "@/lib/financials/nevada-records";
import css from "./local-brief.module.css";

type Props = { communityId: string; communityName: string };

async function LocalHeadline() {
  const story = feedStories((await readLocalNews()).items)[0];
  if (!story) return null;
  return <article className={css.meetings}>
    <div className={css.meetingHead}><h3>Local news</h3><Link href="/news">All news<ArrowRight aria-hidden/></Link></div>
    {isFeature(story) ? <>
      <Link className={css.update} href={carsonCenter.storyHref}>
        <span><b>{story.title}</b><small>Carson Now · {newsDate(story.publishedAt)}</small></span><ChevronRight aria-hidden/>
      </Link>
      <div className={css.links}><Link href={carsonCenter.discussionHref}>Discuss the proposal →</Link>
        <Link href={carsonCenter.debateHref}>Debate →</Link></div>
    </> : <a className={css.update} href={story.sourceUrl} target="_blank" rel="noopener noreferrer">
      <span><b>{story.title}</b><small>Carson Now · {newsDate(story.publishedAt)}</small></span><ArrowUpRight aria-hidden/>
    </a>}
  </article>;
}

export function LocalBrief({ communityId, communityName }: Props) {
  const { today, funding, updates } = localBrief(communityId);
  const percent = funding && funding.value !== null && funding.limit > 0
    ? 100 * funding.value / funding.limit : null;
  const meetings = "/events?communityId=" + encodeURIComponent(communityId) + "&source=official";
  return (
    <aside className={css.brief} aria-labelledby="brief-title">
      <div className={css.heading}>
        <h2 id="brief-title">Your local brief</h2>
        <time dateTime={today}>{briefDate(today)}</time>
      </div>

      <article className={css.funding}>
        <div className={css.eyebrow}><Wallet size={17} aria-hidden />{funding?.caption ?? "Local spending"}</div>
        {funding ? <>
          <h3 className={css.headline}>{funding.title}</h3>
          <p>{funding.intro} <strong>{money(funding.limit).replace(/\.00$/, "")}</strong> {funding.scope}</p>
          {percent !== null && funding.value !== null && <>
            <div className={css.meter} aria-hidden>
              <div style={{ width: Math.min(100, percent) + "%" }} />
            </div>
            <div className={css.total}>
              <strong>{money(funding.value)}</strong>
              <span>{percent.toFixed(1)}% {funding.ratio}</span>
            </div>
          </>}
          <div className={css.note}>{funding.detail}</div>
          <div className={css.links}>
            <Link href={funding.href}>{funding.action}<ArrowRight aria-hidden /></Link>
            <a href={funding.source} target="_blank" rel="noopener noreferrer">{funding.label}<ArrowUpRight aria-hidden /></a>
          </div>
        </> : <>
          <h3 className={css.headline}>Where can I check local spending?</h3>
          <p>We don’t have a reviewed payment comparison for {communityName} yet. Look for budgets, contracts and spending limits in the meeting packets.</p>
          <div className={css.links}>
            <Link href={meetings + "&status=completed&sort=recent"}>Browse meeting packets<ArrowRight aria-hidden /></Link>
          </div>
        </>}
      </article>

      {isCarson(communityId) && <Suspense fallback={null}><LocalHeadline/></Suspense>}
      <article className={css.meetings}>
        <div className={css.meetingHead}>
          <h3>Meeting updates</h3>
          <Link href={meetings + "&status=completed&sort=recent"}>See all<ArrowRight aria-hidden /></Link>
        </div>
        {updates.map(({ day, body, description, href }) => (
          <a className={css.update} key={day + body} href={href} rel="noopener noreferrer" target="_blank">
            <time dateTime={day} aria-label={briefDate(day)} className={css.date}>
              {briefDate(day).slice(0, 3)}<strong>{day.slice(-2)}</strong>
            </time>
            <span><b>{body}</b><small>{description}</small></span>
            <ChevronRight size={17} aria-hidden />
          </a>
        ))}
        {!updates.length && <>
          <p>We have no recent meeting documents for {communityName} in this archive.</p>
          <Link href={meetings + "&status=sources"}>Check official calendars<ArrowRight aria-hidden /></Link>
        </>}
      </article>
      <nav className={css.shelf} aria-label="Accountability resources">
        <Link href={"/accountability?communityId=" + encodeURIComponent(communityId)}><Files aria-hidden />Spending priorities</Link>
        <Link href={"/accountability?view=campaigns&communityId=" + encodeURIComponent(communityId)}>Campaign funding<ArrowUpRight aria-hidden /></Link>
        <Link href={"/accountability?view=timeline&communityId=" + encodeURIComponent(communityId)}><History aria-hidden />Money timeline</Link>
      </nav>
    </aside>
  );
}
