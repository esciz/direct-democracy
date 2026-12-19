import Link from "next/link";
import { ArrowUpRight, Users } from "lucide-react";
import { PageIntro } from "@/components/ui/page-intro";
import { ForumNav, ForumStatus, Scope, SignIn, accent, button, secondary, input, label, muted, readForum, type Params } from "@/components/domain/participation";
import { participate } from "@/lib/participation/actions";
import { publicNames } from "@/lib/participation/member";
import { getPublicOrganizationsForCommunity } from "@/lib/organizations/store";

export const metadata = { title: "Community groups | Direct Democracy" };

export default async function GroupsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { data, member, place } = await readForum(params);
  const path = "/groups?communityId=" + place.id;
  const groups = data?.groups.filter(group => !group.removed) ?? [];
  const listed = data && member ? await getPublicOrganizationsForCommunity(place.id).catch(() => []) : [];
  const matched = groups.find(group => params.organization && group.organization === params.organization);
  if (matched) groups.sort((a,b) => Number(b === matched) - Number(a === matched));
  const names = await publicNames(groups.filter(g => g.author === member?.id).flatMap(g => g.requests.map(r => r.user)));

  return <div className="mx-auto max-w-5xl space-y-6 py-6 [overflow-wrap:anywhere]">
    <ForumNav current="groups" place={place.id} />
    <PageIntro eyebrow={place.name} title="Community groups"
      description="Find people who share an interest, a neighborhood or a point of view. Start a group in your own words or affiliate with a local organization."
      actions={<Link className={secondary} href={"/organizations?communityId=" + place.id}>Organization directory <ArrowUpRight aria-hidden size={16} /></Link>} />
    <ForumStatus id={place.id} status={params.status} available={!!data} page="groups" />
    {data && <>
      <p className="dd-panel-muted p-4 text-sm leading-6">
        Affiliations are self-reported. Joining gives you access to discussions here. It does not confirm outside membership or authorize you to speak for an organization.
        Group names, descriptions and member counts are public. Organizers can see join requests. Group contributions may be reviewed if reported.
      </p>
      {!member ? <SignIn path={params.organization ? path + "&organization=" + encodeURIComponent(params.organization.slice(0, 160)) : path} /> :
        <details className="dd-panel p-5" open={(!matched && !!params.organization) || !groups.length}>
          <summary className="cursor-pointer text-lg font-bold">Create a group or affiliation</summary>
          <form action={participate} className="mt-4 grid gap-4">
            <Scope place={place.id} groups />
            <label className={label}>Group name
              <input className={input} name="name" maxLength={90} minLength={3} placeholder="For example, Westside bus riders" />
            </label>
            <label className={label}>Or use an organization from the directory
              <select className={input} name="organization" defaultValue={params.organization ?? ""}>
                <option value="">Use my group name</option>
                {listed.filter(org => !groups.some(g => g.organization === org.id)).map(org =>
                  <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            </label>
            <label className={label}>What brings you together?
              <textarea className={input} rows={3} name="purpose" minLength={12} maxLength={400} required placeholder="Describe the issues you want to discuss." />
            </label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="approval" className="mt-0.5 size-4 shrink-0" />
              Require organizer approval to join my new group. Directory affiliations always allow self-identification.
            </label>
            <button name="action" value="create-group" className={button + " justify-self-start"}>Create and join</button>
          </form>
        </details>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{place.name} groups</h2>
        {member && <span className={muted}>{groups.filter(g => g.members.includes(member.id)).length} joined</span>}
      </div>
      {!groups.length && <p className="dd-panel p-5">No groups here yet. Start one for a shared interest or join the public discussion.</p>}
      <section className="grid gap-4 sm:grid-cols-2">
        {groups.map(g => {
          const joined = !!member && g.members.includes(member.id);
          const pending = g.requests.some(r => r.user === member?.id);
          const owner = joined && g.author === member?.id;
          const closed = g.approval && !g.members.length && g.author !== member?.id;
          return <article key={g.id} className="dd-panel flex min-w-0 flex-col gap-3 p-5">
            <p className="dd-kicker flex items-center gap-2"><Users size={16} aria-hidden />{g.members.length} {g.members.length === 1 ? "member" : "members"} · {g.approval ? "By approval" : "Open to join"}</p>
            <h3 className="text-xl font-bold">{g.name}</h3>
            <p className={muted}>{g.purpose}</p>
            {g.organization && <Link className={accent} href={"/organizations/" + encodeURIComponent(g.organization)}>View listed organization</Link>}
            {joined && <div className="flex flex-wrap items-center gap-3">
              <span className="dd-chip-accent rounded-full px-3 py-1 text-sm">{owner ? "Organizer" : "Joined"}</span>
              <Link className={accent} href={"/discussions?communityId=" + place.id + "&group=" + g.id}>Group debates</Link>
            </div>}
            {owner && g.approval && <>
              <p className={muted}>If you leave, the longest-standing member becomes organizer. If no one remains, only you can reopen the group.</p>
              {g.requests.map(r => <form key={r.id} action={participate} className="dd-panel-muted flex flex-wrap items-center gap-2 p-3">
                <Scope place={place.id} groups />
                <input type="hidden" name="group" value={g.id} /><input type="hidden" name="request" value={r.id} />
                <span className="w-full text-sm">{names.get(r.user) ?? "Community member"} requested membership</span>
                <button name="action" value="approve" className={button}>Approve</button>
                <button name="action" value="decline" className={secondary}>Decline</button>
              </form>)}
            </>}
            {member && <form action={participate} className="mt-auto flex flex-wrap items-center justify-between gap-3">
              <Scope place={place.id} groups />
              <input type="hidden" name="group" value={g.id} />
              {closed ? <span className={muted}>Inactive</span> :
                <button name="action" value={joined || pending ? "leave" : "join"} className={joined || pending ? secondary : button}>
                  {joined ? "Leave group" : pending ? "Cancel request" : g.approval && g.members.length ? "Request to join" : "Join group"}
                </button>}
              {member.moderator && g.flags.length > 0 ?
                <button className={accent} name="action" value="hide-group">Remove flagged group</button> :
                !owner && (g.flags.includes(member.id) ? <span className={muted}>Flagged</span> :
                  <button className={accent} name="action" value="flag-group">Report group</button>)}
            </form>}
          </article>;
        })}
      </section>
    </>}
  </div>;
}
