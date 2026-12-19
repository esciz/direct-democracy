import { ArrowRight, BookOpen, Landmark, MessageCircle } from "lucide-react";
import Link from "next/link";
import { LocalVoices } from "@/components/domain/local-voices";
import { PageIntro } from "@/components/ui/page-intro";
import { isGuestUser } from "@/lib/auth/session";
import { getCommunityById, getDefaultCommunityForUser, getGeographicCommunities } from "@/lib/community/communities";
import { briefDate, localBrief } from "@/lib/community/local-brief";
import { getVoiceViewer } from "@/lib/profile/local-voices";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export const metadata = { title: "Local voices" };

type Params = { communityId?: string; view?: string; change?: string };

export default async function VoicesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [params, user, viewer] = await Promise.all([
    searchParams, getCurrentSessionUser().catch(() => null), getVoiceViewer().catch(() => null),
  ]);
  const community = getCommunityById(params.communityId) ??
    (user && !isGuestUser(user) ? getDefaultCommunityForUser(user) : getCommunityById("carson-city")!);
  const recent = localBrief(community.id).updates[0];
  const meetings = `/events?communityId=${encodeURIComponent(community.id)}`;
  const status = params.change === "followed" ? "You’re following this voice. Find their profile under Following."
    : params.change === "removed" ? "Removed from your Following list."
    : params.change === "listed" ? "Public community tag saved."
    : params.change === "cleared" ? "Public community tag removed."
    : params.change === "unavailable" ? "The change couldn’t be saved. Refresh the profiles and try again." : "";
  const steps = [
    {
      icon: BookOpen, title: "Make your case",
      detail: "Choose one proposal. Say who it affects, cite the agenda page and explain one tradeoff. What evidence would change your mind?",
      href: recent?.href ?? meetings,
      action: recent ? `${recent.body} · ${briefDate(recent.day)}` : "Find a meeting",
    },
    {
      icon: MessageCircle, title: "Build a public record",
      detail: "Choose which priorities to share under Profile and privacy. Respond to a different view, then follow up with what the board decided and how the result affected residents.",
      href: viewer ? "/profile" : "/auth", action: viewer ? "Manage profile visibility" : "Sign in to set up a profile",
    },
    {
      icon: Landmark, title: "Consider serving",
      detail: "Attend a board meeting, learn how public comment works and look for advisory committee openings. If you’re considering office, explore the role and its filing requirements.",
      href: "/run-for-office/guide", action: "Explore public service",
    },
  ];

  return (
    <div className="space-y-6 py-8">
      <PageIntro
        eyebrow="Local voices"
        title={`Who’s speaking up in ${community.name}?`}
        description="Read what residents have worked on, follow the people you want to hear from and start building your own record of service."
        actions={
          <form action="/voices" method="get" className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:min-w-80">
            <label className="min-w-0 flex-1 text-sm font-semibold text-slate-200">
              Community
              <select name="communityId" defaultValue={community.id} className="dd-input mt-2 block w-full max-w-full px-3 py-3 text-sm">
                {getGeographicCommunities().map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
              </select>
            </label>
            {params.view === "following" && viewer ? <input type="hidden" name="view" value="following" /> : null}
            <button type="submit" className="dd-button-primary rounded-xl px-4 py-3 text-sm font-semibold">View</button>
          </form>
        }
      />
      {status ? <p role="status" className="dd-panel-muted rounded-xl p-4 text-sm text-slate-100">{status}</p> : null}
      <LocalVoices communityId={community.id} communityName={community.name} followingOnly={params.view === "following"} />
      <section id="service" className="scroll-mt-32 space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-50">From a local issue to public service</h2>
        <div className="grid items-stretch gap-4 lg:grid-cols-3">
          {steps.map(({ icon: Icon, title, detail, href, action }, index) => (
            <article key={title} className="dd-panel flex min-w-0 flex-col rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <span className="dd-icon"><Icon aria-hidden size={21} /></span>
                <span className="dd-kicker">Step {index + 1}</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-50">{title}</h3>
              <p className="mb-5 mt-2 flex-1 text-sm leading-6 text-slate-300">{detail}</p>
              <Link className="inline-flex items-center gap-2 text-sm font-semibold text-cyan-200 hover:underline" href={href}>
                {action} <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
              </Link>
            </article>
          ))}
        </div>
        <p className="text-sm leading-6 text-slate-400">People decide who to follow. Follower counts confer no office, eligibility or endorsement.</p>
      </section>
    </div>
  );
}
