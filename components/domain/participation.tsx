import Link from "next/link";
import { getCommunityById, getGeographicCommunities } from "@/lib/community/communities";
import { emptyBoard } from "@/lib/participation/forum";
import { participationMember } from "@/lib/participation/member";
import { readCollection } from "@/lib/participation/storage";
import { MessageSquareText, Users, Video, Milestone } from "lucide-react";

export const button = "dd-button-primary inline-flex items-center gap-2 px-4 py-2 text-sm";
export const secondary = "dd-button-secondary inline-flex items-center gap-2 px-4 py-2 text-sm";
export const input = "dd-input mt-1.5 w-full min-w-0 max-w-full px-3 py-2.5 text-base";
export const label = "block min-w-0 text-sm font-semibold";
export const muted = "text-sm leading-6 text-[var(--dd-muted)]";
export const accent = "text-sm font-semibold text-[var(--dd-blue)] hover:underline";
export type Params = { campaign?:string; result?:string; settings?:string; view?: string; category?: string; page?: string; alert?: string; new?: string; source?: string; communityId?: string; topic?: string; status?: string; group?: string; q?: string; organization?: string };

export async function readForum(params: Params) {
  const member = await participationMember().catch(() => null);
  const place = getCommunityById(params.communityId) ?? getCommunityById(member?.community ?? "") ?? getCommunityById("carson-city")!;
  const data = await readCollection("forum-" + place.id, emptyBoard).catch(() => null);
  return { member, place, data };
}

export function ForumNav({ current, place }: { current: "discussions" | "groups" | "debates"; place?: string }) {
  const suffix = place ? "?communityId=" + encodeURIComponent(place) : "";
  return (
    <nav className="flex flex-wrap gap-1.5" aria-label="Ways to participate">
      {([
        ["discussions", "Text debates", MessageSquareText],
        ["debates", "Video debates", Video],
        ["groups", "Groups", Users],
        ["voices", "Voices", Milestone],
      ] as const).map(([id, title, Icon]) =>
        <Link key={id} href={"/" + id + suffix} aria-current={current === id ? "page" : undefined}
          className={(current === id ? button : secondary) + " !px-3"}><Icon size={16} aria-hidden />{title}</Link>)}
    </nav>
  );
}

const messages: Record<string, string> = {
  created: "Group created. You’re its first member.", joined: "You joined the group.",
  requested: "Your request is waiting for the group organizer.", reviewed: "Membership updated.",
  left: "You’re no longer affiliated with this group.", added: "Your comment was added.", started: "Your debate is open.",
  removed: "Removed.", flagged: "Flagged for moderator review.", restricted: "This action requires membership or permission.",
  duplicate: "This already exists. Check the current list.", "has-replies": "Other members have replied. A moderator can review this topic.",
  invalid: "Check the length and content of each field.", unavailable: "This item is no longer available.",
  failed: "The change could not be saved. Refresh to check for other changes before trying again.",
  signin: "Sign in with an email-confirmed account and finish any pending security steps.",
  audience: "Choose your group first. A second group must be different and have members.",
  limit: "You’ve reached the hourly limit for this action. Please try again later.",
  inactive: "Only the organizer can reopen this closed group.",
};

export function ForumStatus({ id, status, available, page, compact }: { compact?: boolean; id: string; status?: string; available: boolean; page: string }) {
  return <>
    {!compact && <form action={"/" + page} className="flex flex-wrap items-end gap-2">
      <label className={label + " w-full sm:w-72"}>Community
        <select className={input} name="communityId" defaultValue={id}>
          {getGeographicCommunities().map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <button className={secondary}>View community</button>
    </form>}
    {!available ? <p role="alert" className="dd-panel p-4">This community couldn’t be loaded. Try again shortly.</p> :
      status && Object.hasOwn(messages, status) ? <p role="status" className="dd-panel p-4 text-sm">{messages[status]}</p> : null}
  </>;
}

export function SignIn({ path }: { path: string }) {
  return <div className="dd-panel flex flex-wrap items-center justify-between gap-3 p-5">
    <p className={muted}>Sign in with an email-confirmed account to participate. No voter verification is needed.</p>
    <Link className={button} href={"/auth?next=" + encodeURIComponent(path)}>Sign in to participate</Link>
  </div>;
}

export function Byline({ name, user, mine }: { name?: string; user: string; mine: boolean }) {
  return <span className="text-sm font-semibold">{name ?
    <Link className={accent} href={"/citizens/" + encodeURIComponent(user)}>{name}</Link> : "Community member"}{mine && " (you)"}</span>;
}

export function Scope({ place, groups = false }: { place: string; groups?: boolean }) {
  return <><input type="hidden" name="communityId" value={place} /><input type="hidden" name="page" value={groups ? "groups" : "discussions"} /></>;
}
