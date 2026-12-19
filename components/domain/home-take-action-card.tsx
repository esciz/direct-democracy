"use client";

import { useState } from "react";
import { BarChart3, CalendarDays, FilePenLine, Landmark, MessagesSquare, Vote, Bookmark, ChevronRight } from "lucide-react";
import styles from "./civic-home.module.css";
import Link from "next/link";
import type { ReactNode } from "react";

import { HomeVotePreviewPane } from "@/components/domain/home-vote-preview-pane";
import type { VoteQuestionCardSummary } from "@/types/domain";

export type HomeTakeActionIssue = {
  id: string;
  label?: string;
  title: string;
  summary: string;
  meta: string;
  href: string;
};

export type HomeTakeActionMeeting = {
  id: string;
  title: string;
  summary: string;
  meta: string;
  href: string;
  status: "upcoming" | "past";
};

export type HomeTakeActionSignal = {
  id: string;
  label: string;
  title: string;
  summary: string;
  href: string;
  opposingPoint?: string | null;
};

export type HomeTakeActionPoll = {
  id: string;
  title: string;
  summary: string;
  meta: string;
  href: string;
};

export type HomeTakeActionPetition = {
  id: string;
  title: string;
  summary: string;
  meta: string;
  href: string;
};

type HomeTakeActionCardProps = {
  communityName: string;
  communityId: string;
  guest: boolean;
  voteUnavailable: boolean;
  voices: ReactNode;
  meetingFinder: ReactNode;
  voteQuestions: VoteQuestionCardSummary[];
  canVote: boolean;
  activeIssues: HomeTakeActionIssue[];
  savedIssues: HomeTakeActionIssue[];
  meetings: HomeTakeActionMeeting[];
  signals: HomeTakeActionSignal[];
  polls: HomeTakeActionPoll[];
  petitions: HomeTakeActionPetition[];
};

const tabs = [
  ["Vote", Vote], ["Issues", Landmark], ["Meetings", CalendarDays],
  ["Voices", MessagesSquare], ["Polls", BarChart3], ["Petitions", FilePenLine],
] as const;

function Section({ title, href, action, children }: { title:string; href:string; action:string; children:ReactNode }) {
  return <div className={styles.section}>
    <div className={styles.sectionTitle}><h2>{title}</h2><Link href={href}>{action} →</Link></div>
    {children}
  </div>;
}

export function HomeTakeActionCard({
  communityName, communityId, activeIssues, savedIssues, meetings, meetingFinder, signals,
  voteQuestions, canVote, guest, voteUnavailable, petitions, polls, voices,
}: HomeTakeActionCardProps) {
  const [tab, setTab] = useState(0);
  const [saved, setSaved] = useState(false);
  const issues = saved ? savedIssues : activeIssues;
  const calendar = "/events?source=official&communityId=" + communityId;
  const pollUrl = "/polls?communityId=" + communityId;
  return (
    <div className={styles.card}>
      <div className={styles.tabs} role="tablist" aria-label="Civic actions">
        {tabs.map(([title, Icon], i) => (
          <button type="button" role="tab" key={title} id={"action-tab-"+i} aria-controls={"action-panel-"+i}
            aria-selected={tab === i} tabIndex={tab === i ? 0 : -1} onClick={()=>setTab(i)}
            onKeyDown={event=>{
              const next = ({ ArrowLeft: (i+tabs.length-1)%tabs.length, ArrowRight:(i+1)%tabs.length, Home:0, End:tabs.length-1 } as Record<string,number>)[event.key];
              if (typeof next !== "number") return;
              event.preventDefault();
              setTab(next);
              document.getElementById("action-tab-"+next)?.focus();
            }}>
            <Icon aria-hidden />{title}
          </button>
        ))}
      </div>
      {[
        <HomeVotePreviewPane key="vote" questions={voteQuestions} canVote={canVote} guest={guest} unavailable={voteUnavailable}/>,
        <Section key="issues" title="Issues to follow" href="/issues" action="All issues">
          <div className={styles.switcher}>
            <button type="button" aria-pressed={!saved} onClick={()=>setSaved(false)}>Active</button>
            <button type="button" aria-pressed={saved} onClick={()=>setSaved(true)}><Bookmark size={15} aria-hidden/> Saved ({savedIssues.length})</button>
          </div>
          {issues.length ? issues.map(issue=><Link key={issue.id} href={issue.href} className={styles.entry} prefetch={false}>
            <span><small>{issue.meta}</small><strong>{issue.title}</strong><span>{issue.summary}</span></span>
            <ChevronRight size={18} aria-hidden />
          </Link>) : <p>{saved ? "Save an issue from its page to return to it here." : "No reviewed issues are available for this area yet."}</p>}
        </Section>,
        <Section key="meetings" title={communityName + " meetings"} href={calendar} action="Calendar">
          {meetingFinder}
          {(["upcoming","past"] as const).map(status=>{
            const list = meetings.filter(m=>m.status===status);
            return list.length > 0 && <div key={status}><h3>{status==="upcoming"?"Coming up":"Recent decisions"}</h3>
              {list.map(m=><Link key={m.id} href={m.href} className={styles.entry} prefetch={false}>
                <CalendarDays size={20} aria-hidden/><span><small>{m.meta}</small><strong>{m.title}</strong>{m.summary}</span>
              </Link>)}</div>;
          })}
          {!meetings.some(m=>m.status==="upcoming") && <p>Check <Link href={calendar+"&status=sources"}>official calendars</Link> for upcoming dates and schedule changes.</p>}
        </Section>,
        <div key="voices" className={styles.voices}>
          {voices}
          {signals.length>0 && <details className={styles.how}><summary>More perspectives and debates</summary>
            {signals.map(s=><Link className={styles.entry} key={s.id} href={s.href}>
              <span><small>{s.label}</small><strong>{s.title}</strong>{s.summary}{s.opposingPoint && <span>{s.opposingPoint}</span>}</span>
            </Link>)}
          </details>}
        </div>,
        <Section key="polls" title="Community polls" href={pollUrl} action="All polls">
          <p>See what neighbors think. These are informal responses, separate from verified civic votes.</p>
          {polls.map(poll=><Link key={poll.id} className={styles.entry} href={poll.href}>
            <BarChart3 size={23} aria-hidden /><span><strong>{poll.title}</strong><small>{poll.meta}</small>{poll.summary}</span>
          </Link>)}
          {!polls.length && <div className={styles.empty}><BarChart3 size={26} aria-hidden/><h3>No active polls in {communityName}</h3>
            <p>Explore local priorities and see how residents can propose a question.</p>
            <Link href={"/community/"+communityId}>Visit the community →</Link></div>}
          <div className={styles.actions}><Link href="/community-pulse">Community pulse →</Link><Link href={guest?"/auth?next=/polls":pollUrl}>{guest?"Sign in to participate":"Participation options"} →</Link></div>
        </Section>,
        <Section key="petitions" title="Petitions" href="/petitions" action="All petitions">
          <p>Review the requested change, who can act on it and how much support it has.</p>
          {petitions.map(p=><Link key={p.id} href={p.href} className={styles.entry}>
            <FilePenLine aria-hidden/><span><small>{p.meta}</small><strong>{p.title}</strong>{p.summary}</span>
          </Link>)}
          {!petitions.length && <div className={styles.empty}><FilePenLine size={26} aria-hidden/>
            <h3>No public petitions to show here yet</h3>
            <p>Start with a local issue, identify the responsible office and describe a specific change.</p>
            <Link href="/who-represents-me">Find my representatives →</Link></div>}
          <div className={styles.actions}><Link href="/petitions">Check signing eligibility →</Link><Link href="/issues">Find an issue →</Link></div>
        </Section>,
      ].map((panel,i)=><div key={i} hidden={i!==tab} role="tabpanel" id={"action-panel-"+i} aria-labelledby={"action-tab-"+i}>{panel}</div>)}
    </div>
  );
}
