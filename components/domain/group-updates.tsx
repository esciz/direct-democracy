import Link from "next/link";
import { Goal, Bell, BellOff, CalendarDays, Check, FileCheck2, HandHeart, Landmark, MessageSquareText, Newspaper, Radio, Vote } from "lucide-react";
import { organize, readGroupInbox } from "@/lib/organizing/actions";
import { groupPath, inboxRevision, type Alert, type groupInbox } from "@/lib/organizing/inbox";
import { kinds, labels, type GroupUpdate, type GroupView } from "@/lib/organizing/updates";
import type { CivicSource } from "@/lib/organizing/sources";
import { accent, button, secondary, input, label, muted } from "./participation";
import {topicById} from "@/lib/issue-tracker/topics";
import {organizeHref} from "@/lib/issue-tracker/organize";
import { GroupDraft } from "./group-draft";

const icons={campaign:Goal,news:Newspaper,event:CalendarDays,vote:Vote,decision:FileCheck2,petition:HandHeart,discussion:MessageSquareText};
const actions={campaign:"Open campaign",news:"Read news",event:"View event",vote:"Review vote",decision:"Review decision",petition:"View petition",discussion:"Join discussion"};
const posts={campaign:"Campaign",news:"News",event:"Event",vote:"Vote",decision:"Decision",petition:"Petition",discussion:"Discussion"};
const descriptions={campaign:"Organizer milestone",record:"Linked meeting record",organizer:"Organizer update",discussion:"Group discussion",automatic:"Topic match"};
const status:Record<string,string>={
  drafted:"Private draft saved. Review it below.",published:"Published to the group.", discarded:"Draft discarded.",
  preferences:"Your group alerts have been updated.",keywords:"Topic tracking updated.",read:"Marked as read.",
  withdrawn:"Update withdrawn.",removed:"Reported update removed.",flagged:"Flagged for moderator review.",
  invalid:"Check the fields and try again.",restricted:"Only current members with permission can do that.",
  unavailable:"That item is unavailable. Check the latest group and source details.",failed:"We couldn’t confirm all changes. Refresh the page to check.",
  signin:"Sign in to continue.",stale:"An update or source changed. Review the latest version before trying again.",
  duplicate:"That update or topic is already listed.",limit:"Check the hourly limit or withdraw an older update to make space.",
};
const formatted=(value:string)=>new Date(value.length===10 ? value+"T12:00Z" : value).toLocaleDateString("en-US",{
  timeZone:"America/Los_Angeles", month:"short",day:"numeric",year:"numeric",
  ...(value.length>10 ? {hour:"numeric",minute:"2-digit"} as const : {}),
});
export function AlertStatus({code}:{code?:string}) {
  return code && Object.hasOwn(status,code) ? <p role="status" className="dd-panel-muted p-4 text-sm font-semibold">{status[code]}</p> : null;
}
export function Target({place,group,action,target,revision}:{
  place:string;group:string;action:string;target?:string;revision?:string;
}) {
  return <>
    <input type="hidden" name="communityId" value={place}/><input type="hidden" name="group" value={group}/>
    <input type="hidden" name="action" value={action}/>
    {target && <input type="hidden" name="target" value={target}/>}
    {revision !== undefined && <input type="hidden" name="revision" value={revision}/>}
  </>;
}
type Scope = { group:string; place:string; view:GroupView };
export function Preferences({group,place,view,open}:Scope & {open:boolean}) {
  return <details open={open} id="alerts" className="dd-panel scroll-mt-24 p-5">
    <summary className="cursor-pointer text-base font-bold">
      {view.muted || !view.enabled.length ? <BellOff className="mx-1 inline" size={17} aria-hidden/> : <Bell className="mx-1 inline" size={17} aria-hidden/>}
      My alerts · {view.muted || !view.enabled.length ? "Muted" : view.enabled.length===kinds.length ? "All updates" : view.enabled.length+" categories"}
    </summary>
    <form action={organize} className="mt-4 space-y-4">
      <Target place={place} group={group} action="preferences" revision={view.revision}/>
      <fieldset>
        <legend className={muted}>Choose what appears in your notification bell and inbox. Events include agenda matches for active issue campaigns. You can always read the full group feed here.</legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {kinds.map(kind=><label key={kind} className="dd-panel-muted flex min-h-11 items-center gap-2 p-3 text-sm font-semibold">
            <input className="size-4 accent-[var(--dd-action)]" type="checkbox" name="enabled" value={kind} defaultChecked={view.enabled.includes(kind)} />
            {labels[kind]}
          </label>)}
        </div>
      </fieldset>
      <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
        <input className="size-4 accent-[var(--dd-action)]" type="checkbox" name="muted" defaultChecked={view.muted}/>Mute this group and keep my category choices
      </label>
      <button className={button}>Save my alerts</button>
    </form>
  </details>;
}

export function Organizer({group,place,view,items,name,affiliation}:{items:CivicSource[]; name:string;affiliation:boolean}&Scope) {
  if (!view.owner) return null;
  const draft=view.draft;
  return <section id="organize" className="dd-panel scroll-mt-24 space-y-3 p-5 sm:p-6">
    <p className="dd-kicker">Organizer tools</p>
    <h2 className="text-xl font-bold">Update your members</h2>
    <p className={muted}>Group updates stay on this site. Current and future members can read them. Members choose their own alerts.{affiliation && " You’re organizing an independent affiliation group. Speak for the group only."}</p>
    {draft && <div className="dd-panel-muted space-y-3 p-4 sm:p-5">
      <p className="dd-kicker">Private draft · {posts[draft.kind]} · {name}</p>
      <h3 className="text-lg font-bold">{draft.title}</h3><p className="whitespace-pre-wrap leading-7">{draft.body}</p>
      {draft.href && <Link href={draft.href} className={accent}>{draft.sourceTitle} →</Link>}
      {draft.stale && <p role="alert" className="dd-chip-warning rounded-xl p-3 text-sm">This source changed or became unavailable. Choose a current record and save the draft again.</p>}
      <div className="flex flex-wrap gap-3">
        <form action={organize}>
          <Target place={place} group={group} action="publish" revision={view.draftRevision} />
          <button disabled={draft.stale} className={button+" disabled:opacity-60"}>Publish to group</button>
        </form>
        <form action={organize}>
          <Target place={place} group={group} action="discard" revision={view.draftRevision} />
          <button className={secondary}>Discard draft</button>
        </form>
      </div>
    </div>}
    <details className="border-t border-[var(--dd-border)] pt-3">
      <summary className={accent+" cursor-pointer py-1"}>{draft ? "Edit private draft" : "Write a group update"}</summary>
      <GroupDraft key={view.draftRevision} group={group} place={place} items={items} draft={draft} revision={view.draftRevision}
        choices={kinds.filter(k=>k!=="discussion" && k!=="campaign").map(k=>[k,posts[k]])}/>
    </details>
    <details id="watch" className="scroll-mt-28 border-t border-[var(--dd-border)] pt-3">
      <summary className={accent+" cursor-pointer py-1"}><Radio size={16} aria-hidden className="mr-2 inline"/>Track local topics automatically</summary>
      <form action={organize} className="mt-3 space-y-3">
        <Target place={place} group={group} action="keywords" revision={view.keywordRevision}/>
        <p className={muted}>A match in a local title or summary appears as a topic match. Members see up to 10 events in the next 30 days and 10 items from the last 30 days. These matches don’t represent a group position.</p>
        <label className={label}>Topics
          <input className={input} name="keywords" maxLength={250} defaultValue={view.keywords.join(", ")} placeholder="public transit, water, parks" />
        </label>
        <p className={muted}>Enter up to five words or phrases, 3–45 characters each, separated by commas. Leave blank to stop automatic matching.</p>
        <button className={secondary}>Save topics</button>
      </form>
    </details>
    <p className="text-xs leading-5 text-[var(--dd-muted)]">Up to six updates per hour and 60 published updates per group. Withdraw old updates to make room.</p>
  </section>;
}

export function UpdateCard({item,group,place,alert}:{ item:GroupUpdate;group:string;place:string;alert?:Alert }) {
  const Icon=icons[item.kind];
  const row=alert?.membership;
  const issue=item.issueId?topicById(item.issueId):undefined;
  return <article className={"dd-panel min-w-0 space-y-3 p-4 sm:p-5 "+(!item.read ? "border-l-4 border-l-[var(--dd-blue)]" : "")}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="dd-kicker inline-flex items-center gap-2"><Icon size={16} aria-hidden/>{posts[item.kind]}</span>
      {!item.read && <span className="dd-chip-accent rounded-full px-2 py-1 text-xs font-semibold">Unread</span>}
      <time className={muted} dateTime={item.date}>{issue?"Meeting date · ":item.origin==="record" && "Record date · "}{formatted(item.origin==="automatic" || item.origin==="record" ? item.date.slice(0,10) : item.date)}</time>
    </div>
    {row && <p className="flex flex-wrap gap-x-2 text-sm">
      {[row,...(alert?.also ?? [])].map(m=><Link key={m.group} href={groupPath(m.communityId,m.group)+(issue?"&issue="+issue.id+"#campaigns":"")} className={accent}>{m.name} →</Link>)}
      <span className={muted}>{row.place}</span>
    </p>}
    <h3 className="text-lg font-bold leading-6">{item.title}</h3>
    <p className="text-xs font-semibold text-[var(--dd-muted)]">{issue?"On the agenda for a tracked campaign":descriptions[item.origin]}</p>
    {item.body && <p className="whitespace-pre-wrap text-sm leading-6 text-[var(--dd-secondary)]">{item.body}</p>}
    {item.sourceTitle && item.origin==="organizer" && <p className="dd-panel-muted p-3 text-sm font-semibold">
      <Landmark aria-hidden size={16} className="mr-2 inline" />{item.sourceTitle}{item.sourceDate && " · "+formatted(item.sourceDate)}
    </p>}
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {issue && <Link className={accent} href={organizeHref(issue)+"#comment"}>Plan a public comment →</Link>}
      {item.href && <Link href={item.href} prefetch={false} className={secondary}>{actions[item.kind]} →</Link>}
      {!item.read && <form action={alert ? readGroupInbox : organize}>
        {alert ? <><input type="hidden" name="item" value={item.id}/><input type="hidden" name="communityId" value={place}/></> :
          <Target place={place} group={group} action="read" target={item.id}/>}
        <button className={accent+" inline-flex min-h-10 items-center gap-1"}><Check size={15} aria-hidden/>Mark read</button>
      </form>}
      {row ? <Link href={groupPath(place,group)+"&settings=1#alerts"} className={accent}>My alerts</Link> :
        (item.canRemove || item.canFlag) ? <form action={organize}>
          <Target place={place} group={group} action={item.canRemove ? "withdraw" : "flag"} target={item.id}/>
          <button className="min-h-10 text-sm font-semibold text-[var(--dd-muted)] hover:underline">{item.canRemove ? "Withdraw update" : "Report update"}</button>
        </form> : item.flagged ? <span className={muted}>Reported</span> : null}
    </div>
  </article>;
}

type Inbox = Awaited<ReturnType<typeof groupInbox>>;
export function InboxUpdates({inbox,code,page,category}:{inbox:Inbox;code?:string;page?:string;category?:string}) {
  if (!inbox.member) return null;
  const kind=kinds.find(k=>k===category);
  const filtered=inbox.alerts.filter(a=>!kind||a.item.kind===kind);
  const pages=Math.max(1,Math.ceil(filtered.length/6));
  const index=Math.min(pages,Math.max(1,Math.floor(Number(page))||1));
  const url=(n:number)=>"/notifications?page="+n+(kind?"&category="+kind:"")+"#group-updates";
  return <section id="group-updates" className="scroll-mt-28 space-y-4 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-xl font-bold"><Bell aria-hidden size={18}/>Group updates · {inbox.unread} unread</h2>
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/groups?view=mine" className={accent}>My groups →</Link>
        {inbox.unread>0 && <form action={readGroupInbox}>
          <input type="hidden" name="revision" value={inboxRevision(inbox.alerts)}/>
          <button className={secondary}>Mark all group updates read</button>
        </form>}
      </div>
    </div>
    <AlertStatus code={code}/>
    {inbox.partial && <p className={muted}>Some group updates are temporarily unavailable. The unread count may be incomplete.</p>}
    {inbox.alerts.length>0 && <nav aria-label="Filter group alerts" className="flex flex-wrap gap-2">
      {(["",...kinds] as const).map(k=><Link key={k} className={(kind??"")===k?button:secondary}
        aria-current={(kind??"")===k?"page":undefined} href={"/notifications"+(k?"?category="+k:"")+"#group-updates"}>{k?labels[k]:"All"}</Link>)}
    </nav>}
    {!filtered.length && <div className="dd-panel p-5">
      <p className={muted}>{kind ? "No alerts in this category." : inbox.memberships.length ? "You’re caught up. Updates will appear here based on each group’s alert settings." : "Join a group to follow local news, decisions, events, votes, petitions and discussions."}</p>
      <Link className={accent+" mt-3 inline-block"} href="/groups">Find a group →</Link>
    </div>}
    {filtered.slice((index-1)*6,index*6).map(alert=><UpdateCard key={alert.membership.communityId+alert.item.id} alert={alert}
      place={alert.membership.communityId} group={alert.membership.group} item={alert.item}/>)}
    {pages>1 && <div className="flex flex-wrap items-center gap-3">
      {index>1 && <Link className={secondary} href={url(index-1)}>Previous</Link>}
      <span className={muted}>Page {index} of {pages}</span>{index<pages && <Link className={secondary} href={url(index+1)}>Next</Link>}
    </div>}
  </section>;
}
