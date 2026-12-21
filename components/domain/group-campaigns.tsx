import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronRight, FileSignature, Goal, Landmark, Plus, Users } from "lucide-react";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { civicEventDay } from "@/lib/events/lifecycle";
import { organizeHref } from "@/lib/issue-tracker/organize";
import { topicHref, topics, type Topic } from "@/lib/issue-tracker/topics";
import { localIssue, issueForumPath } from "@/lib/participation/issue";
import { changeCampaign } from "@/lib/organizing/campaign-actions";
import type { CampaignRecords } from "@/lib/organizing/campaign-records";
import { assessments, type CampaignAssessment, type CampaignView, type flaggedCampaigns } from "@/lib/organizing/campaigns";
import { groupPath } from "@/lib/organizing/inbox";
import type { CivicSource } from "@/lib/organizing/sources";
import { SharePublicLink } from "./share-public-link";
import { CampaignBuilder } from "./campaign-builder";
import { accent, button, input, label, muted, secondary } from "./participation";

type Scope = { place:string; group:string };
type CampaignProps = Scope & { c:CampaignView };
type ListProps = Scope & { owner:boolean; campaigns:CampaignView[]; issue?:Topic };
const panel = "dd-panel min-w-0 space-y-4 p-5 sm:p-6";
const heading = "flex items-center gap-2 text-lg font-bold tracking-tight";
const notice = "dd-chip-warning rounded-xl px-3 py-2 text-sm leading-6";
const date = (s:string) => new Date(s.length===10 ? s+"T12:00:00Z" : s)
  .toLocaleDateString("en-US",{timeZone:"America/Los_Angeles",day:"numeric",month:"short",year:"numeric"});
const number = (n:number) => n.toLocaleString("en-US");
const assessment:Record<CampaignAssessment,string> = {
  met:"Goal met", partial:"Partly met", unmet:"Goal unmet", unclear:"Still unclear",
};
const results:Record<string,string> = {
  created:"Campaign launched. Group members can participate now.",
  saved:"Changes saved.", removed:"Campaign removed.", signin:"Sign in to continue.",
  restricted:"You don’t have permission to make this change.",
  invalid:"Check the fields and dates, then try again.", duplicate:"That campaign or change already exists.",
  unavailable:"The campaign or public record is unavailable. Check the latest details.",
  stale:"The campaign or meeting changed. Review the latest version and try again.",
  closed:"This campaign has ended. You can still withdraw a commitment.",
  failed:"We couldn’t confirm this change. Refresh to check before you try again.",
  limit:"The campaign limit was reached. Check how many campaigns are active or try again later.",
};

export function CampaignResult({code}:{code?:string}) {
  if (!code || !Object.hasOwn(results,code)) return null;
  const ok = ["created","saved","removed"].includes(code);
  return <p id="campaign-result" role={ok?"status":"alert"} className={"scroll-mt-24 rounded-xl p-4 text-sm font-semibold "+(ok?"dd-chip-accent":"dd-chip-warning")}>
    {results[code]}
  </p>;
}

function Progress({c}:{c:CampaignView}) {
  const reached = c.supporters>=c.target;
  return <div className="space-y-2">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
      <p><strong className="text-xl tabular-nums">{number(c.supporters)}</strong> of {number(c.target)} {c.target===1?"supporter":"supporters"}</p>
      {reached ? <span className="font-bold text-[var(--dd-teal)]">Target reached</span> :
        <span className={muted}>{number(c.target-c.supporters)} to go</span>}
    </div>
    <div role="progressbar" aria-label="Supporter target" aria-valuenow={Math.min(c.supporters,c.target)}
      aria-valuemin={0} aria-valuemax={c.target} className="h-2.5 overflow-hidden rounded-full bg-[var(--dd-border)]">
      <div className="h-full rounded-full bg-[var(--dd-blue)]" style={{width:Math.min(100,100*c.supporters/c.target)+"%"}}/>
    </div>
  </div>;
}

function State({c}:{c:CampaignView}) {
  return <span className={(c.active?"dd-chip-accent":"dd-chip")+" rounded-full px-3 py-1 text-xs font-bold"}>
    {c.closedAt ? "Closed" : !c.active ? "Deadline passed" : c.deadline ? "Open through "+date(c.deadline) : "Active"}
  </span>;
}

export function CampaignList({group,place,campaigns,owner,issue}:ListProps) {
  const path=(issue ? issueForumPath("groups",issue,group) : groupPath(place,group))+"&campaign=";
  const filtered=issue ? campaigns.filter(c=>c.issueId===issue.id) : campaigns;
  const live=filtered.filter(c=>c.active), past=filtered.filter(c=>!c.active);
  const canStart=owner && campaigns.filter(c=>c.active).length<12 && campaigns.length<60;
  return <section id="campaigns" className={panel+" scroll-mt-24"}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={heading}><Goal size={20} aria-hidden/>Action campaigns</h2>
      {canStart &&
        <Link className={button} href={path+"new"}><Plus size={16} aria-hidden/>Start a campaign</Link>}
    </div>
    {issue && <div className="space-y-2">
      <h3 className="font-bold">{issue.title}</h3>
      <p className={muted}>{issue.question}</p>
      {!live.length && <p className={muted}>No active campaign in this group for this issue. {canStart
        ? "Choose a goal for members to consider." : "You can suggest a goal in the group discussion."}</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link className={accent} href={topicHref(issue)}>Review issue timeline →</Link>
        <Link className={accent} href={issueForumPath("discussions",issue,group)}>Discuss with members →</Link>
        <Link className={accent} href={groupPath(place,group)+"#campaigns"}>Show all campaigns</Link>
      </div>
    </div>}
    {!issue && !live.length && <p className={muted}>{owner
      ? "Set a goal, gather supporters, organize a group petition and follow the public decision."
      : "No active campaigns yet. When the organizer starts one, you can show support, sign a group petition or plan to attend a meeting."}</p>}
    {live.length>0 && <div className={"grid gap-3 "+(live.length>1?"sm:grid-cols-2":"")}>
      {live.map(c=><Link href={path+c.id} key={c.id} prefetch={false}
        className="dd-panel-muted flex min-w-0 flex-col gap-3 p-4 hover:border-[var(--dd-blue)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <State c={c}/>{c.supporting && <span className={accent}>You support this</span>}
        </div>
        <h3 className="text-lg font-bold leading-snug">{c.title}</h3>
        {!issue && c.issueId && <span className={accent}>{localIssue(c.issueId,place)?.title}</span>}
        <p className={muted+" line-clamp-2"}>{c.goal}</p>
        <div className="mt-auto"><Progress c={c}/></div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={muted}>{[c.petition && number(c.signatures)+" signed", c.evidence.upcoming && c.evidence.event && "Meeting "+date(c.evidence.event.date),
            c.evidence.decision && "Assessment available"].filter(Boolean).join(" · ")}</span>
          <span className={accent+" inline-flex items-center gap-1"}>View campaign <ArrowRight size={15} aria-hidden/></span>
        </div>
      </Link>)}
    </div>}
    {past.length>0 && <details>
      <summary className="cursor-pointer py-2 text-sm font-bold">Past campaigns · {past.length}</summary>
      {past.map(c=><Link key={c.id} href={path+c.id} prefetch={false} className="flex items-center justify-between gap-2 border-t border-[var(--dd-border)] py-3">
        <span><strong className={accent}>{c.title}</strong><span className={muted+" block"}>{number(c.supporters)} supporters · {c.evidence.decision ? "Assessment available" : "View timeline"}</span></span>
        <ChevronRight size={16} aria-hidden/>
      </Link>)}
    </details>}
  </section>;
}

function Fields({place,group,id,revision,action}:Scope & {id:string;revision:string;action:string}) {
  return <>
    <input type="hidden" name="communityId" value={place}/>
    <input type="hidden" name="group" value={group}/>
    <input type="hidden" name="campaign" value={id}/>
    <input type="hidden" name="revision" value={revision}/>
    <input type="hidden" name="action" value={action}/>
  </>;
}

function Control({place,group,c,action,children,enabled,text,style=secondary}:CampaignProps & {
  action:string; children?:ReactNode; enabled?:boolean; text:string; style?:string;
}) {
  return <form action={changeCampaign} className="min-w-0 space-y-3">
    <Fields place={place} group={group} id={c.id} revision={c.revision} action={action}/>
    {enabled!==undefined && <input type="hidden" name="enabled" value={enabled?"1":"0"}/>}
    {(action==="rsvp" || action==="speak") && enabled && <input type="hidden" name="meetingDate" value={c.evidence.event?.date}/>}
    {children}
    <FormSubmitButton className={style} idleLabel={text} pendingLabel="Saving…"/>
  </form>;
}

function PublicLink({row}:{row:CivicSource}) {
  return <Link href={row.href} prefetch={false} className="dd-panel-muted block min-w-0 space-y-1 p-4 hover:border-[var(--dd-blue)]">
    <span className="dd-kicker">{date(row.date)}</span>
    <span className="block text-sm font-bold leading-6">{row.title}</span>
    <span className={muted+" block"}>{row.detail}</span>
    <span className={accent+" block pt-1"}>{row.kind==="decision"?"Review votes and minutes":"Open meeting details"} →</span>
  </Link>;
}

function Commitments(props:CampaignProps) {
  const {c} = props;
  const event=c.evidence.event;
  const issue=localIssue(c.issueId,props.place);
  return <div className="min-w-0 space-y-4">
    <section className={panel}>
      <h2 className={heading}><Users aria-hidden size={19}/>Group support</h2>
      <Progress c={c}/>
      {c.supporting && <p className="flex items-center gap-2 text-sm font-bold text-[var(--dd-teal)]"><Check size={17} aria-hidden/>You support this goal</p>}
      {(c.active || c.supporting) && <Control {...props} action="support" enabled={!c.supporting}
        text={c.supporting?"Withdraw support":"Support this goal"} style={c.supporting?secondary:button}/>}
      <p className={muted}>Support, signatures and RSVPs are separate. Members see totals. Your choices stay private and you can withdraw them, even after closing. Leaving the group removes them.</p>
    </section>
    {c.petition && <section className={panel}>
      <h2 className={heading}><FileSignature size={19} aria-hidden/>Group petition</h2>
      <blockquote className="whitespace-pre-wrap border-l-2 border-[var(--dd-blue)] pl-4 leading-7">{c.petition}</blockquote>
      <p className="text-sm font-bold">{number(c.signatures)} {c.signatures===1?"signature":"signatures"}{c.signed && " · You signed"}</p>
      <p className={muted}>Signing adds one informal signature for your member account. This stays within the group. It has no effect on an official vote or government petition.</p>
      {(c.active || c.signed) && <Control {...props} action="sign" enabled={!c.signed} text={c.signed?"Withdraw signature":"Sign group petition"}/>}
    </section>}
    {c.meeting && <section className={panel}>
      <h2 className={heading}><CalendarDays size={19} aria-hidden/>Meeting plans</h2>
      {event ? <PublicLink row={event}/> : <p className={notice}>The meeting is no longer available in the public calendar. Check the host’s schedule.</p>}
      {c.evidence.changed && <p className={notice}>The date changed{c.meetingDate ? " from "+date(c.meetingDate) : ""}. Only plans for the current date count.</p>}
      {event && <p className="text-sm font-bold">{number(c.attending)} {c.attending===1?"RSVP":"RSVPs"}{c.going?" · You responded":""}</p>}
      {c.needsConfirmation && <p className={muted}>Your previous RSVP is no longer current.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {c.canRsvp && !c.going && <Control {...props} action="rsvp" enabled text={c.needsConfirmation?"Confirm new date":"I plan to attend"}/>}
        {(c.going || c.needsConfirmation) && <Control {...props} action="rsvp" enabled={false} text="Withdraw RSVP"/>}
      </div>
      {issue || c.speaking || c.reconfirmSpeaking ? <div className="space-y-3 border-t border-[var(--dd-border)] pt-4">
        <h3 className="font-bold">Public comment</h3>
        {event && <p className="text-sm font-semibold">{number(c.volunteers)} {c.volunteers===1?"volunteer":"volunteers"} for {date(event.date)}{c.speaking && " · You volunteered"}</p>}
        {c.reconfirmSpeaking && <p className={muted}>Your previous offer to speak is no longer current.</p>}
        <p className={muted}>Volunteering is separate from your RSVP. It only updates the group count. Check the official agenda and register with the host if required. No comment is submitted.</p>
        <div className="flex flex-wrap gap-2">
          {issue && c.canRsvp && <Link className={secondary} href={organizeHref(issue)+"#comment"}>Prepare my comment</Link>}
          {issue && c.canRsvp && !c.speaking && <Control {...props} action="speak" enabled
            text={c.reconfirmSpeaking?"Volunteer for new date":"I can give public comment"}/>}
          {(c.speaking || c.reconfirmSpeaking) && <Control {...props} action="speak" enabled={false} text="Withdraw offer to speak"/>}
        </div>
      </div> : <p className={muted}>RSVPs show plans only. Check the host’s instructions for registration and public comment.</p>}
    </section>}
  </div>;
}

function Timeline({c}:{c:CampaignView}) {
  const {event,decision,matches} = c.evidence;
  const items = [{when:c.date, text:"Campaign launched"}];
  if (c.meetingUpdatedAt && c.meetingUpdatedAt!==c.date)
    items.push({when:c.meetingUpdatedAt,text:c.meeting?"Meeting plan updated":"Meeting unlinked"});
  if (event) items.push({when:event.date,text:c.evidence.upcoming?"Meeting scheduled":"Linked meeting date"});
  if (c.closedAt) items.push({when:c.closedAt,text:"Campaign closed"});
  if (c.deadline && !c.closedAt) items.push({when:c.deadline,text:"Participation deadline"});
  if (matches.length) items.push({when:matches[0].date,text:"Named votes recorded at linked meeting"});
  if (c.outcome && decision) {
    items.push({when:decision.date,text:"Decision cited by organizer"});
    items.push({when:c.outcome.date,text:"Organizer assessment added"});
  }
  items.sort((a,b)=>civicEventDay(a.when)!.localeCompare(civicEventDay(b.when)!));
  return <section className={panel}>
    <h2 className={heading}><Landmark aria-hidden size={19}/>Decision timeline</h2>
    <ol className="ml-1.5">
      {items.map(({when,text})=><li key={text} className="relative border-l-2 border-[var(--dd-border)] pb-4 pl-5 last:border-transparent last:pb-0">
        <span className="absolute -left-[7px] top-1.5 size-3 rounded-full border-2 border-[var(--dd-panel)] bg-[var(--dd-blue)]"/>
        <time className={muted} dateTime={when}>{date(when)}</time>
        <p className="text-sm font-semibold leading-6">{text}</p>
      </li>)}
    </ol>
    <p className={muted}>Dates use Nevada time. A meeting match shows where a vote took place. It doesn’t establish which issues mattered to the group or why officials voted as they did.</p>
    {matches.length>0 ? <details open={matches.length<=2}>
      <summary className="cursor-pointer py-2 text-sm font-bold">Votes at this meeting · {matches.length}</summary>
      <div className="space-y-3">{matches.map(row=><PublicLink key={row.id} row={row}/>)}</div>
    </details> : c.meeting && <p className={muted}>No matching roll calls yet. This page checks the latest published minutes when you open it.</p>}
    <div className="space-y-3 border-t border-[var(--dd-border)] pt-4">
      <h3 className="font-bold">Did the decision meet the goal?</h3>
      {c.outcome ? decision ? <>
        <p className="dd-kicker">Organizer assessment · {date(c.outcome.date)}</p>
        <p className="text-lg font-bold">{assessment[c.outcome.assessment]}</p>
        <p className="whitespace-pre-wrap text-sm leading-6">{c.outcome.note}</p>
        <PublicLink row={decision}/>
      </> : <p className={notice}>The cited decision is unavailable. The assessment is hidden until the source can be verified.</p>
        : <p className={muted}>Awaiting an organizer’s assessment. A local roll call dated on or after launch is required. Reaching the supporter target alone doesn’t answer this question.</p>}
    </div>
  </section>;
}

function OrganizerTools({events,...props}:CampaignProps & {events:CivicSource[]}) {
  const {c}=props;
  const {choices}=c.evidence;
  return <section className={panel}>
    <p className="dd-kicker">Organizer tools</p>
    {c.active && <details>
      <summary className="cursor-pointer py-2 font-bold">{c.meeting?"Update meeting plan":"Add a meeting"}</summary>
      {events.length || c.meeting ? <Control {...props} action="meeting" text="Update meeting plan">
        <label className={label}>Public meeting
          <select name="slot" required className={input} defaultValue="">
            <option value="" disabled>Choose a meeting</option>
            {events.map(e=><option key={e.id} value={e.id+"@"+e.date}>{date(e.date)} · {e.title}</option>)}
            {c.meeting && <option value="detach">Remove the current meeting</option>}
          </select>
        </label>
        {c.meeting && <p className={muted}>Replacing or removing a meeting clears RSVPs, offers to speak and automatic vote matches. Confirming a changed date keeps only plans for the new date.</p>}
      </Control> : <p className={muted}>No upcoming public meetings are listed here yet. Check back after the next calendar update.</p>}
    </details>}
    <details>
      <summary className="cursor-pointer py-2 font-bold">{c.outcome?"Review assessment":"Assess a public decision"}</summary>
      {choices.length>0 ? <Control {...props} action="outcome" text="Save assessment">
        <p className={muted}>Choose a relevant local decision. Explain how the recorded action compares with the goal. Members will see this as the organizer’s interpretation.</p>
        <label className={label}>Decision
          <select name="decision" className={input} required defaultValue={c.evidence.decision?.id ?? ""}>
            <option value="" disabled>Select a roll call</option>
            {choices.map(row=><option key={row.id} value={row.id}>{date(row.date)} · {row.title}</option>)}
          </select>
        </label>
        <details>
          <summary className={accent+" cursor-pointer py-2"}>Read votes and minutes</summary>
          <div className="max-h-64 space-y-3 overflow-auto">{choices.map(row=><PublicLink key={row.id} row={row}/>)}</div>
        </details>
        <label className={label}>How closely did the decision match the goal?
          <select className={input} name="assessment" required defaultValue={c.evidence.decision ? c.outcome?.assessment : ""}>
            <option value="" disabled>Choose an assessment</option>
            {assessments.map(key=><option key={key} value={key}>{assessment[key]}</option>)}
          </select>
        </label>
        <label className={label}>What changed? Cite the relevant language.
          <textarea name="note" rows={4} className={input} required minLength={12} maxLength={600}
            defaultValue={c.evidence.decision ? c.outcome?.note : ""}/>
        </label>
      </Control> : <p className={muted}>No eligible local roll call is available yet. You can assess a decision after the campaign ends.</p>}
      {c.outcome && <div className="mt-4"><Control {...props} action="clear-outcome" text="Remove assessment"/></div>}
    </details>
    {!c.closedAt && <details>
      <summary className="cursor-pointer py-2 font-bold">Close campaign</summary>
      <Control {...props} action="close" text="Confirm closure">
        <p className={muted}>Closing ends new commitments permanently. The timeline stays available and members can withdraw their choices.</p>
      </Control>
    </details>}
  </section>;
}

export function CampaignPage({place,group,name,community,owner,selected,campaigns,records,result,issue:requested}:ListProps & {
  name:string; community:string; selected:string; records:CampaignRecords; result?:string;
}) {
  const path=groupPath(place,group);
  const c=campaigns.find(x=>x.id===selected);
  const issue=c ? localIssue(c.issueId,place) : requested;
  const back=(issue ? issueForumPath("groups",issue,group) : path)+"#campaigns";
  const scope={place,group};
  return <>
    <nav className="flex flex-wrap items-center justify-between gap-3">
      <Link className={accent+" inline-flex items-center gap-2"} href={back}><ArrowLeft size={16} aria-hidden/>{name}</Link>
      <SharePublicLink path={path} label="Copy group invitation"/>
    </nav>
    <CampaignResult code={result}/>
    {records.unavailable && <p className={notice}>Public meeting records are temporarily unavailable. Campaign commitments remain accessible.</p>}
    {selected==="new" && owner ? <>
      <header className="space-y-2"><p className="dd-kicker">{community} · {name}</p><h1 className="dd-title">Start a campaign</h1></header>
      <CampaignBuilder key={group+":"+issue?.id} {...scope} name={name} events={records.events} today={civicEventDay(new Date())!}
        initialIssue={issue?.id} issues={topics.filter(t=>t.communityId===place).map(({id,title,question})=>({id,title,question}))}/>
    </> : !c ? <section className={panel}><h1 className="text-xl font-bold">Campaign unavailable</h1>
      <Link className={accent} href={back}>Browse group campaigns →</Link>
    </section> : <>
      <header className={panel}>
        <div className="flex flex-wrap items-center gap-3"><span className="dd-kicker">{community} · Member campaign</span><State c={c}/></div>
        <h1 className="dd-title">{c.title}</h1>
        {issue && <Link className={accent+" block"} href={topicHref(issue)}>Tracked issue · {issue.title} →</Link>}
        <p className="max-w-3xl whitespace-pre-wrap leading-7">{c.goal}</p>
        <div className="flex flex-wrap items-center gap-4">
          <Link className={secondary} href={issue ? issueForumPath("discussions",issue,group) : "/discussions?"+new URLSearchParams({communityId:place,group})}>Group discussions</Link>
          <SharePublicLink path={path+"&campaign="+c.id} label="Copy member link"/>
        </div>
        <p className={muted}>Invite supporters with the group link. They’ll need to join to see this campaign. Anyone who joins later can also see it.</p>
      </header>
      <div className="grid min-w-0 items-start gap-5 md:grid-cols-2">
        <Commitments {...scope} c={c}/>
        <div className="min-w-0 space-y-4">
          <Timeline c={c}/>
          {c.owner && <OrganizerTools {...scope} c={c} events={records.events}/>}
          {c.canFlag ? <Control {...scope} c={c} action="flag" text="Report campaign" style={muted+" min-h-11 font-semibold"}/> :
            c.flagged && <p className={muted}>Reported for review</p>}
        </div>
      </div>
    </>}
  </>;
}

export function CampaignReports({place,reports}:{place:string;reports:ReturnType<typeof flaggedCampaigns>}) {
  return <section className={panel}>
    <h2 className={heading}>Reported campaigns</h2>
    {reports.map(row=><form className="dd-panel-muted space-y-2 p-4 text-sm" key={row.id} action={changeCampaign}>
      <Fields place={place} group={row.group} id={row.id} revision={row.revision} action="remove"/>
      <strong>{row.name} · {row.title}</strong>
      <p>{row.goal}</p>{row.petition && <p>{row.petition}</p>}{row.note && <p>{row.note}</p>}
      <button className={secondary}>Remove reported campaign</button>
    </form>)}
  </section>;
}
