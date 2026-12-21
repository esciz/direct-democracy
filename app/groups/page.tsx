import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Bell, Check, DoorOpen, LockKeyhole, MessageSquareText, Plus, Users } from "lucide-react";
import { PageIntro } from "@/components/ui/page-intro";
import { ForumNav, ForumStatus, Scope, SignIn, accent, button, secondary, input, label, muted, readForum, type Params } from "@/components/domain/participation";
import { AlertStatus, Organizer, Preferences, Target, UpdateCard } from "@/components/domain/group-updates";
import { CampaignList, CampaignPage, CampaignReports, CampaignResult } from "@/components/domain/group-campaigns";
import { liveCampaignRecords } from "@/lib/organizing/campaign-records";
import { campaignViews, flaggedCampaigns } from "@/lib/organizing/campaigns";
import { SharePublicLink } from "@/components/domain/share-public-link";
import { topicHref, type Topic } from "@/lib/issue-tracker/topics";
import { issueForumPath, localIssue } from "@/lib/participation/issue";
import { participate } from "@/lib/participation/actions";
import { type Group } from "@/lib/participation/forum";
import { publicNames } from "@/lib/participation/member";
import { getPublicOrganizationsForCommunity, organizationGroupTarget } from "@/lib/organizations/store";
import { organize } from "@/lib/organizing/actions";
import { catalog, groupInbox, groupPath } from "@/lib/organizing/inbox";
import { flaggedUpdates, groupUpdates, kinds, labels, needsSources, type GroupView } from "@/lib/organizing/updates";
import type { CivicSource } from "@/lib/organizing/sources";

export const dynamic = "force-dynamic";
export const metadata = { title:"Groups & organizing | Direct Democracy" };
type Forum = Awaited<ReturnType<typeof readForum>>;
type Member = Forum["member"];
const mine = "/groups?view=mine";
const notifications = "/notifications#group-updates";
const wrapper = "mx-auto max-w-5xl space-y-5 pb-10 [overflow-wrap:anywhere]";
const count = (n:number)=>n.toLocaleString()+" "+(n===1?"member":"members");
const kindName = {decision:"Decision",news:"News",event:"Event",vote:"Vote",petition:"Petition"};
const publicInfo = "Group names, descriptions and membership counts are public. Updates, campaigns and discussions are visible to current and future members. Members can choose alerts or mute a group. Affiliations are self-reported.";

function IssuePrompt({issue}:{issue:Topic}) {
  return <section id="organize" className="dd-panel scroll-mt-24 space-y-2 p-5 sm:p-6">
    <p className="dd-kicker">Organize around a local issue</p>
    <h2 className="text-xl font-bold">{issue.title}</h2>
    <p className="leading-7">{issue.question}</p>
    <p className={muted}>What should residents ask local officials? Join or start a group to compare ideas. Organizers can launch a campaign, gather signatures and plan public comments. Each group decides what to support.</p>
    <Link href={topicHref(issue)} className={accent}>Review the issue timeline →</Link>
  </section>;
}

function Join({g,place,member,campaign,issue}:{g:Group;place:string;member:Member;campaign?:string;issue?:Topic}) {
  const destination = (issue ? issueForumPath("groups",issue,g.id) : groupPath(place,g.id))+(campaign ? "&campaign="+encodeURIComponent(campaign) : "");
  if (!member) return <Link className={button} href={"/auth?next="+encodeURIComponent(destination)}>Sign in to join</Link>;
  const joined=g.members.includes(member.id),pending=g.requests.some(r=>r.user===member.id);
  const inactive=g.approval && !g.members.length && g.author!==member.id;
  return <form action={participate} className="flex flex-wrap items-center gap-4">
    <Scope place={place} groups/><input type="hidden" name="group" value={g.id}/>
    {issue && <input type="hidden" name="issue" value={issue.id}/>}
    {campaign && <input type="hidden" name="campaign" value={campaign}/>}
    {inactive ? <p className={muted}>Inactive</p> : <button name="action" value={joined||pending?"leave":"join"} className={joined||pending?secondary:button}>
      {joined?"Leave group":pending?"Cancel request":g.approval && g.members.length?"Request to join":"Join group"}
    </button>}
    {member.moderator && g.flags.length ? <button className={accent} name="action" value="hide-group">Remove flagged group</button> :
      g.author!==member.id && (g.flags.includes(member.id)?<span className={muted}>Flagged</span>:<button className={accent} name="action" value="flag-group">Report group</button>)}
  </form>;
}

function GroupLabel({g}:{g:Group}) {
  return <p className="dd-kicker flex flex-wrap items-center gap-2"><Users size={16} aria-hidden/>{count(g.members.length)} · {g.approval?"By approval":"Open to join"}{g.organization && " · Community affiliation"}</p>;
}
function Listed({g,place}:{g:Group;place:string}) {
  return g.organization ? <div className="space-y-2">
    <Link className={accent} href={"/organizations/"+encodeURIComponent(g.organization)+"?communityId="+place}>View listed organization ↗</Link>
    <p className={muted}>Members run this affiliation group independently. The listed organization has not verified it.</p>
  </div>:null;
}

async function Requests({place,g}:{place:string;g:Group}) {
  const names=await publicNames(g.requests.map(r=>r.user));
  return <section className="dd-panel space-y-3 p-5">
    <h2 className="text-lg font-bold">Membership requests · {g.requests.length}</h2>
    {g.requests.map(r=><form key={r.id} action={participate} className="dd-panel-muted flex flex-wrap items-center gap-2 p-3">
      <Scope place={place} groups/><input type="hidden" name="group" value={g.id}/><input type="hidden" name="request" value={r.id}/>
      <span className="mr-auto text-sm">{names.get(r.user) ?? "Community member"} requested membership</span>
      <button name="action" value="approve" className={button}>Approve</button>
      <button name="action" value="decline" className={secondary}>Decline</button>
    </form>)}
  </section>;
}

function GroupFeed({g,place,view,params,issue}:{g:Group;place:string;view:GroupView;params:Params;issue?:Topic}) {
  const filter=kinds.find(k=>k===params.category);
  const rows=view.updates.filter(u=>!filter || u.kind===filter);
  const pages=Math.max(1,Math.ceil(rows.length/8));
  const index=Math.min(pages,Math.max(1,Math.floor(Number(params.page))||1));
  const path=issue ? issueForumPath("groups",issue,g.id) : groupPath(place,g.id);
  const url=(kind:string,n=1)=>path+(kind?"&category="+kind:"")+"&page="+n+"#updates";
  return <section id="updates" className="scroll-mt-28 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold">Member updates · {view.unread} unread</h2>
      {view.unread>0 && <form action={organize}>
        <Target place={place} group={g.id} action="read-all"/>
        {view.updates.filter(u=>!u.read).map(u=><input key={u.id} type="hidden" name="target" value={u.id}/>)}
        <button className={secondary}><Check size={16} aria-hidden/>Mark group read</button>
      </form>}
    </div>
    {view.keywords.length>0 && <p className={muted}>Automatically tracking {view.keywords.join(", ")}. Topic matches come from public records and carry no endorsement.</p>}
    {!!view.updates.length && <nav className="flex flex-wrap gap-2" aria-label="Filter updates">
      {(["",...kinds] as const).map(k=><Link className={(filter??"")===k?button:secondary} aria-current={(filter??"")===k?"page":undefined}
        key={k} href={url(k)}>{k?labels[k]:"All"}</Link>)}
    </nav>}
    {!rows.length && <div className="dd-panel space-y-2 p-5">
      <p className="font-semibold">{filter?"No updates in this category.":"No group updates yet."}</p>
      <p className={muted}>{view.owner?"Set topics above to follow local records, or prepare an update for your members.":"New discussions, organizer posts and matching local records will appear here."}</p>
      <Link href={issue ? issueForumPath("discussions",issue,g.id) : "/discussions?communityId="+place+"&group="+g.id} className={accent}>Start a group discussion →</Link>
    </div>}
    {rows.slice((index-1)*8,index*8).map(item=><UpdateCard key={item.id} item={item} group={g.id} place={place}/>)}
    {pages>1 && <div className="flex flex-wrap items-center gap-3">
      {index>1 && <Link className={secondary} href={url(filter??"",index-1)}>Previous</Link>}
      <span className={muted}>Page {index} of {pages}</span>
      {index<pages && <Link className={secondary} href={url(filter??"",index+1)}>Next</Link>}
    </div>}
  </section>;
}

async function Detail({g,forum,params,issue}:{g:Group;forum:Forum;params:Params;issue?:Topic}) {
  const {data,place,member}=forum;
  const id=place.id;
  const joined=!!member && g.members.includes(member.id);
  const now = Date.now();
  const records = data && joined && (params.campaign || g.campaigns?.length) ? await liveCampaignRecords(id,now) : undefined;
  const campaigns = data && joined ? campaignViews(data,member,g.id,records,now) : [];
  const campaign = typeof params.campaign==="string" && /^[0-9a-f-]{36}$/.test(params.campaign) ? params.campaign : undefined;
  if (joined && member && params.campaign && records) return <div className={wrapper}>
    <CampaignPage issue={issue} name={g.name} community={place.name} place={id} group={g.id} owner={member.id===g.author}
      selected={params.campaign} campaigns={campaigns} records={records} result={params.result} />
  </div>;
  const result=joined && (member?.id===g.author || needsSources(g)) ? await catalog(id):{items:[],partial:false};
  const view=data && joined ? groupUpdates(data,member,g.id,id,result.items,now,records):null;
  const debate=issue ? issueForumPath("discussions",issue,g.id) : "/discussions?communityId="+id+"&group="+g.id;
  return <div className={wrapper}>
    <nav className="flex flex-wrap items-center justify-between gap-3">
      <Link href={issue ? issueForumPath("groups",issue)+"#organize" : "/groups?communityId="+id} className={accent+" inline-flex items-center gap-2"}><ArrowLeft size={16} aria-hidden/>{place.name} groups</Link>
      {member && <Link href={notifications} className={secondary}><Bell size={16} aria-hidden/>Group inbox</Link>}
    </nav>
    <header className="dd-panel space-y-3 p-5 sm:p-7">
      <GroupLabel g={g}/>
      <h1 className="dd-title">{g.name}</h1>
      <p className="max-w-3xl leading-7 text-[var(--dd-secondary)]">{g.purpose}</p>
      <Listed g={g} place={id}/>
      {view ? <div className="flex flex-wrap items-center gap-3">
        <Link className={button} href={debate}><MessageSquareText size={16} aria-hidden/>Group debates</Link>
        <SharePublicLink path={groupPath(id,g.id)} label="Copy group link" />
        <span className={muted}>{view.owner?"Organizer":"Member"} · {place.name}</span>
      </div> : <>
        <p className={muted}>{publicInfo} Joining enables in-app alerts for all categories.</p>
        {campaign && <p className="font-semibold">Join this group to view member campaigns.</p>}
        <Join g={g} place={id} member={member} campaign={campaign} issue={issue}/>
      </>}
    </header>
    {!view && issue && <IssuePrompt issue={issue}/>}
    <CampaignResult code={params.result}/>
    {params.status && <ForumStatus compact id={id} status={params.status} available page="groups"/>}
    {params.alert && <div id="alert-result" className="scroll-mt-28"><AlertStatus code={params.alert}/></div>}
    {view && <>
      {(result.partial || records?.unavailable) && <p className="dd-panel-muted p-4 text-sm">Some local records are unavailable. Group discussions and saved updates remain accessible.</p>}
      {view.owner && g.approval && !!g.requests.length && <Requests g={g} place={id}/>}
      <CampaignList issue={issue} place={id} group={g.id} owner={view.owner} campaigns={campaigns}/>
      <Preferences place={id} group={g.id} view={view} open={params.settings==="1"}/>
      <Organizer place={id} group={g.id} view={view} items={result.items} name={g.name} affiliation={!!g.organization}/>
      <GroupFeed issue={issue} g={g} place={id} params={params} view={view}/>
      <details className="dd-panel p-5"><summary className="cursor-pointer font-semibold">Membership and reporting</summary>
        <p className={muted+" my-3"}>{publicInfo} Reported updates may be reviewed by a moderator.
          {view.owner && " Leaving clears your private draft and transfers organizing to the longest-standing member still in the group."}
          {view.owner && g.approval && " If no one remains, only you can reopen this group."}</p>
        <Join g={g} place={id} member={member} issue={issue}/>
      </details>
    </>}
  </div>;
}

async function MyGroups({place,issue}:{place:string;issue?:Topic}) {
  const {member,memberships,partial,unread}=await groupInbox();
  return <div className={wrapper}>
    <PageIntro eyebrow="Across communities" title="My groups" description="Pick up a discussion, check a local decision or change the alerts you receive."
      actions={<Link href={issue ? issueForumPath("groups",issue)+"#organize" : "/groups?communityId="+place} className={secondary}>Find more groups</Link>}/>
    {!member ? <SignIn path={issue ? issueForumPath("groups",issue)+"&view=mine" : mine}/> : <>
      <Link href={notifications} className={button}><Bell size={16} aria-hidden/>Group inbox · {unread} unread</Link>
      {partial && <p className={muted}>Some memberships or public records are temporarily unavailable.</p>}
      {!memberships.length && <p className="dd-panel p-5">When you join a group, you’ll find its updates and notification controls here.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {memberships.map(m=>{
          const path=issue?.communityId===m.communityId ? issueForumPath("groups",issue,m.group) : groupPath(m.communityId,m.group);
          return <article className="dd-panel space-y-3 p-5" key={path}>
            <p className="dd-kicker">{m.place} · {m.view.owner?"Organizer":"Member"}</p>
            <h2 className="text-xl font-bold"><Link href={path}>{m.name}</Link></h2>
            <p className={muted}>{count(m.count)} · {m.view.muted || !m.view.enabled.length ? "Muted":m.view.unread+" unread"}
              {m.requests>0 && " · "+m.requests+" pending requests"}</p>
            {m.activeCampaigns>0 && <Link className={accent+" block"} href={groupPath(m.communityId,m.group)+"#campaigns"}>
              {m.activeCampaigns} active {m.activeCampaigns===1 ? "campaign" : "campaigns"} →
            </Link>}
            <div className="flex flex-wrap items-center gap-4">
              <Link href={path} className={secondary}>Open group</Link><Link href={path+"&settings=1#alerts"} className={accent}>My alerts →</Link>
            </div>
          </article>;
        })}
      </div>
    </>}
  </div>;
}

function CivicItems({items,place}:{items:CivicSource[];place:string}) {
  const choices = (["event","decision","vote","petition","news"] as const)
    .flatMap(kind => items.find(item => item.kind===kind) ?? []);
  if (!choices.length) return null;
  return <section className="dd-panel space-y-3 p-5 sm:p-6">
    <h2 className="text-xl font-bold">Public records · {place}</h2>
    <p className={muted}>These examples include older records. Organizers can link them to an update or track topics for new matches.</p>
    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {choices.map(row=><Link key={row.id} href={row.href} className="dd-panel-muted space-y-2 p-4" prefetch={false}>
        <span className="dd-kicker">{kindName[row.kind]} · {row.date}</span>
        <h3 className="font-bold leading-6">{row.title}</h3>
        <span className={accent+" inline-flex items-center gap-1"}>Open record <ArrowRight size={15} aria-hidden/></span>
      </Link>)}
    </div>
  </section>;
}

export default async function GroupsPage({searchParams}:{searchParams:Promise<Params & {issue?:string}>}) {
  const params=await searchParams;
  const forum=await readForum(params);
  const {member,data,place}=forum;
  const issue=params.communityId===place.id ? localIssue(params.issue,place.id) : undefined;
  const path=issue ? issueForumPath("groups",issue) : "/groups?communityId="+place.id;
  if (params.view==="mine") return <MyGroups place={place.id} issue={issue}/>;
  const groups=data?.groups.filter(g=>!g.removed) ?? [];
  const selected=groups.find(g=>g.id===params.group || (params.organization && params.organization===g.organization));
  if (selected) return <Detail issue={issue} g={selected} forum={forum} params={params}/>;
  const [directory,sources]=await Promise.all([
    data && (member || params.organization) ? getPublicOrganizationsForCommunity(place.id).catch(()=>[]):Promise.resolve([]),catalog(place.id),
  ]);
  const listed=directory.filter(org=>organizationGroupTarget(org,place.id)?.community.id===place.id && !groups.some(g=>g.organization===org.id));
  const prefill=listed.find(o=>o.id===params.organization);
  const joined=groups.filter(g=>member && g.members.includes(member.id));
  const reports=data ? flaggedCampaigns(data,member) : [];
  const flagged=data?flaggedUpdates(data,member):[];
  const createPath=params.organization ? path+"&organization="+encodeURIComponent(String(params.organization).slice(0,160)):path;
  return <div className={wrapper}>
    <PageIntro eyebrow={place.name} title="Groups & organizing"
      description="Join a group to support a campaign or start your own group to organize one. Plan for public meetings and gather signatures. Follow local decisions, votes, petitions, news and discussions."
      actions={<><Link href={issue ? path+"&view=mine" : mine} className={button}><Users size={16} aria-hidden/>My groups</Link>
        <Link className={secondary} href={"/organizations?communityId="+place.id}>Organizations <ArrowUpRight size={15} aria-hidden/></Link></>} />
    {issue && <IssuePrompt issue={issue}/>}
    <ForumStatus id={place.id} status={params.status} available={!!data} page="groups"/>
    {params.alert && <div id="alert-result" className="scroll-mt-28"><AlertStatus code={params.alert}/></div>}
    <CampaignResult code={params.result}/>
    {reports.length>0 && <CampaignReports place={place.id} reports={reports}/>}
    {params.group && <p className={muted}>That group is unavailable here.</p>}
    {data && <>
      {member && <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={notifications} className={accent+" inline-flex items-center gap-2"}><Bell size={17} aria-hidden/>Group inbox →</Link>
        <span className={muted}>{joined.length} joined in {place.name}</span>
      </div>}
      {prefill && <section className="dd-panel space-y-2 p-5">
        <p className="dd-kicker">Independent affiliation · {place.name}</p>
        <h2 className="text-xl font-bold">Organize around {prefill.name}</h2>
        <p className={muted}>Start a group for people who identify with this organization. Members run it independently. Anyone can join and choose which updates to follow.</p>
        <Link href={"/organizations/"+encodeURIComponent(prefill.id)+"?communityId="+place.id} className={accent}>View organization →</Link>
      </section>}
      {!member ? <SignIn path={createPath}/> : <details key={prefill?.id ?? place.id} className="dd-panel p-5 sm:p-6" open={!!prefill || !groups.length}>
        <summary className="cursor-pointer text-lg font-bold"><Plus size={18} className="mr-2 inline" aria-hidden/>Create a group or affiliation</summary>
        <form action={participate} className="mt-4 grid gap-4">
          <Scope place={place.id} groups/>
          {issue && <input type="hidden" name="issue" value={issue.id}/>}
          <label className={label}>Group name
            <input className={input} name="name" maxLength={90} minLength={3} placeholder="For example, Westside bus riders"/>
          </label>
          <label className={label}>Or start a community group for a listed organization
            <select className={input} name="organization" defaultValue={prefill?.id ?? ""}>
              <option value="">Use my group name</option>
              {listed.map(org=><option key={org.id} value={org.id}>{org.name}</option>)}
            </select>
          </label>
          <label className={label}>What brings you together?
            <textarea className={input} rows={3} name="purpose" minLength={12} maxLength={400} required placeholder="What would you like to do together?"/>
          </label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="approval" className="mt-0.5 size-4 shrink-0"/>
            Require approval to join. Directory affiliations always allow self-identification.
          </label>
          <p className={muted}>A listed organization’s name takes precedence over the custom name. This creates an independent group. It does not grant authority to speak for an organization.</p>
          <button name="action" value="create-group" className={button+" justify-self-start"}>Create and join</button>
        </form>
      </details>}
      {flagged.length>0 && <section className="dd-panel space-y-3 p-5">
        <h2 className="text-lg font-bold">Reported group updates</h2>
        {flagged.map(r=><form key={r.id} action={organize} className="dd-panel-muted space-y-2 p-4 text-sm">
          <Target place={place.id} group={r.group} action="remove" target={r.id}/><input type="hidden" name="from" value="moderation"/>
          <strong>{r.name} · {r.title}</strong><p>{r.body}</p><button className={secondary}>Remove reported update</button>
        </form>)}
      </section>}
      <section className="space-y-3">
        <h2 className="text-xl font-bold">{place.name} groups</h2>
        {!groups.length ? <div className="dd-panel space-y-2 p-5">
          <p className="font-bold">Start the first group in {place.name}</p>
          <p className={muted}>Choose a neighborhood, shared interest or affiliation. Set a supporter goal, collect group signatures and follow the public decision.</p>
        </div>:<div className="grid gap-4 sm:grid-cols-2">
          {[...groups].sort((a,b)=>Number(joined.includes(b))-Number(joined.includes(a))).map(g=>{
            const inGroup=joined.includes(g), url=issue ? issueForumPath("groups",issue,g.id) : groupPath(place.id,g.id);
            return <article key={g.id} className="dd-panel flex min-w-0 flex-col gap-3 p-5">
              <GroupLabel g={g}/>
              <h3 className="text-xl font-bold"><Link href={url} className="hover:underline">{g.name}</Link></h3>
              <p className={muted}>{g.purpose}</p>
              <Listed g={g} place={place.id}/>
              <div className="mt-auto flex flex-wrap items-center gap-3">
                <Link href={inGroup && issue ? url+"#campaigns" : url} className={inGroup?button:secondary}>{inGroup?<DoorOpen size={16} aria-hidden/>:<LockKeyhole size={15} aria-hidden/>}
                  {inGroup ? (issue ? "Issue campaigns" : "Member updates") : "View group"}</Link>
                {inGroup && <Link className={accent} href={url+"&settings=1#alerts"}>My alerts</Link>}
                {g.author===member?.id && inGroup && <span className={muted}>Organizer{g.requests.length ? " · "+g.requests.length+" requests":""}</span>}
              </div>
              {!inGroup && member && <Join g={g} member={member} place={place.id} issue={issue}/>}
            </article>;
          })}
        </div>}
        <p className={muted}>{publicInfo} Joining enables in-app alerts for all categories. Organizers can review join requests.</p>
      </section>
    </>}
    <CivicItems items={sources.items} place={place.name}/>
    <ForumNav current="groups" place={place.id}/>
  </div>;
}
