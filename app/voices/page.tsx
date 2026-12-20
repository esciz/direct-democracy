import { ArrowRight, BookOpen, Landmark, MessageCircle, BadgeCheck, Vote } from "lucide-react";
import Link from "next/link";
import { LocalVoices } from "@/components/domain/local-voices";
import { PageIntro } from "@/components/ui/page-intro";
import { isGuestUser } from "@/lib/auth/session";
import { getCommunityById, getDefaultCommunityForUser, getGeographicCommunities } from "@/lib/community/communities";
import { briefDate, localBrief } from "@/lib/community/local-brief";
import { getVoiceViewer } from "@/lib/profile/local-voices";
import { voicesPath } from "@/lib/profile/voice-policy";
import { getVoiceAccess } from "@/lib/voices/access";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export const metadata = { title: "Local voices" };

type Params = { communityId?: string; view?: string; change?: string; page?: string };

export default async function VoicesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, user, viewer, access] = await Promise.all([
    searchParams, getCurrentSessionUser().catch(() => null), getVoiceViewer().catch(() => null),
    getVoiceAccess().catch(() => null),
  ]);
  const community = getCommunityById(params.communityId) ??
    (user && !isGuestUser(user) ? getDefaultCommunityForUser(user) : getCommunityById("carson-city")!);
  const following = params.view === "following";
  const place = "?communityId=" + encodeURIComponent(community.id);
  const recent = localBrief(community.id).updates[0];
  const meetings = `/events?communityId=${encodeURIComponent(community.id)}`;
  const status = params.change === "followed" ? "You’re following this voice. Their public activity will appear in Following."
    : params.change === "removed" ? "Removed from your Following list."
    : params.change === "listed" ? "Public community tag saved."
    : params.change === "cleared" ? "Public community tag removed."
    : params.change === "unavailable" ? "The change couldn’t be saved. Refresh the profiles and try again." : "";
  const steps = [
    {
      icon: BookOpen, title: "Participate as a citizen",
      detail: "Choose an issue, read a proposal and bring a question to a discussion. Join a group to keep working on it.",
      links: [["Discussions", "/discussions" + place], ["Groups", "/groups" + place], [recent ? `${recent.body} · ${briefDate(recent.day)}` : "Find a meeting", recent?.href ?? meetings]],
    },
    {
      icon: MessageCircle, title: "Build a public record",
      detail: "Share a source, answer a different point of view and follow up on the decision. Choose what others can see on your profile.",
      links: [[viewer ? "Manage profile visibility" : "Set up your profile", viewer ? "/profile#profile-visibility" : "/auth"], ["Check voter verification", "/account/verification"]],
    },
    {
      icon: BadgeCheck, title: "Become a trusted voice",
      detail: "Verify your email and voter record. Ask a reviewer to check an example of your civic work. Approval unlocks video arguments and candidacy announcements.",
      links: [[access?.canReview ? "Review requests" : access?.trusted ? "Check your access" : access?.pending ? "Review pending" : "Request review", "/voices/review"], ["Video debates", "/debates"]],
    },
    {
      icon: Vote, title: "Consider candidacy",
      detail: "Explore races and draft a platform. An announcement shares your intent. Check filing and ballot requirements with the election office.",
      links: [["Explore public service", "/run-for-office/guide"], ["Browse races", "/run-for-office/races"], ["View announcements", "/voices/announcements"]],
    },
    {
      icon: Landmark, title: "Represent your community",
      detail: "Public office comes through election or appointment. See who serves now and compare their decisions with the commitments they made.",
      links: [["Find officials", "/officials"], ["Track decisions", "/accountability"]],
    },
  ];

  return (
    <div className="space-y-6 pb-8">
      <PageIntro
        eyebrow="Local voices"
        title={following ? "Voices you follow" : `Who’s speaking up in ${community.name}?`}
        description={following ? "Catch up on public discussions and civic work from people you follow across communities."
          : "Read residents’ recent contributions, explore their civic résumés and follow the people you want to hear from."}
        actions={following ? (
          <Link className="dd-button-secondary inline-flex items-center gap-2 px-4 py-3 text-sm" href={voicesPath(community.id)}>
            Find more voices <ArrowRight aria-hidden size={16} />
          </Link>
        ) : (
          <form action="/voices" method="get" className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:min-w-80">
            <label className="min-w-0 flex-1 text-sm font-semibold text-slate-200">
              Community
              <select name="communityId" defaultValue={community.id} className="dd-input mt-2 block w-full max-w-full px-3 py-3 text-sm">
                {getGeographicCommunities().map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
              </select>
            </label>
            <button type="submit" className="dd-button-primary rounded-xl px-4 py-3 text-sm font-semibold">View</button>
          </form>
        )}
      />
      {status ? <p role="status" className="dd-panel-muted rounded-xl p-4 text-sm text-slate-100">{status}</p> : null}
      <nav aria-label="Participation tools" className="flex flex-wrap gap-3">
        <Link href={"/statements" + place} className="dd-button-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm">Check public statements <ArrowRight size={16} aria-hidden /></Link>
        <Link className="dd-button-secondary inline-flex min-h-11 items-center px-4 py-2 text-sm"
          href={viewer ? "/profile#civic-resume" : "/auth?next=%2Fprofile"}>{viewer ? "My civic résumé" : "Build a civic résumé"}</Link>
      </nav>
      <LocalVoices communityId={community.id} communityName={community.name} followingOnly={following} page={Number(params.page)} />
      <Link href="#service" className="dd-panel dd-inverse flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--dd-mint)]">Your path to public service</p>
          <p className="mt-1 font-bold">From citizen to representative</p>
        </div>
        <span className="flex items-center gap-2 text-sm font-semibold">{access?.trusted ? "Trusted voice · active" : access?.pending ? "Trust review pending" : "See how to get involved"} <ArrowRight size={16} aria-hidden /></span>
      </Link>
      <section id="service" className="scroll-mt-32 space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-50">From a local issue to public service</h2>
        <ol className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {steps.map(({ icon: Icon, title, detail, links }, index) => (
            <li key={title} className="dd-tile flex flex-col p-4">
              <div className="flex items-center justify-between">
                <span className="dd-icon"><Icon aria-hidden size={21} /></span>
                <span className="dd-kicker">Step {index + 1}</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-50">{title}</h3>
              <p className="mb-5 mt-2 flex-1 text-sm leading-6 text-slate-300">{detail}</p>
              <div className="grid gap-1">
                {links.map(([action, href]) => (
                  <Link key={href} className="inline-flex min-h-9 items-center justify-between gap-2 text-sm font-semibold text-[var(--dd-blue)] hover:underline" href={href}>
                    {action} <ArrowRight aria-hidden className="size-4 shrink-0" />
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p className="text-sm leading-6 text-slate-400">Followers show interest. They grant no permissions, extra voting power or public office.</p>
      </section>
    </div>
  );
}
