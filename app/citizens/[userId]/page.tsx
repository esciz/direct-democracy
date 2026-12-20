import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, MapPin, Users } from "lucide-react";
import { changeVoiceFollow } from "@/app/voices/actions";
import { CivicResume } from "@/components/domain/civic-resume";
import { SharePublicLink } from "@/components/domain/share-public-link";
import { ProfileImagePlaceholder } from "@/components/domain/profile-image-placeholder";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { getCommunityById } from "@/lib/community/communities";
import { getVoiceFollowState } from "@/lib/profile/local-voices";
import { publicVoiceAccount, publicResident, voicesPath, voiceProfilePath } from "@/lib/profile/voice-policy";
import { prisma } from "@/lib/prisma";
import { voiceFields } from "@/lib/voices/access";
import { voicePolicy } from "@/lib/voices/policy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Civic résumé | Direct Democracy" };

type Props = {
  searchParams: Promise<{ from?: string; communityId?: string; work?: string; page?: string; change?: string }>;
  params: Promise<{ userId: string }>;
};
function publicImage(path?: string | null) {
  if (path && /^(?:\/(?!\/)|https:\/\/)[^"'()<>\s\\]+$/.test(path)) return path;
}

export default async function CitizenProfilePage({ params, searchParams }: Props) {
  const [{ userId }, query] = await Promise.all([params, searchParams]);
  const place = query.from === "voices" ? getCommunityById(query.communityId) : undefined;
  const [user, account] = await Promise.all([
    prisma.user.findFirst({ where: { id: userId, ...publicResident },
      select: { id: true, name: true, username: true, bio: true, avatarUrl: true,
        jurisdiction: { select: { name: true } }, profileContent: { select: {
          profileImageUrl: true, bannerImageUrl: true, profileTheme: true, localIssues: true, stateIssues: true,
          nationalIssues: true, profession: true, professionPublic: true, experience: true, experiencePublic: true,
        } } },
    }),
    prisma.identityAccount.findUnique({ where: { userId }, select: { ...voiceFields, email: true } }),
  ]);
  if (!user || !account || !publicVoiceAccount(account) || account.emailVerificationStatus !== "verified") notFound();
  const state = await getVoiceFollowState(user.id);
  const trusted = voicePolicy(account).trusted;
  const path = voiceProfilePath(user.id);
  const profile = user.profileContent;
  const banner = publicImage(profile?.bannerImageUrl) ?? "/community/cc.webp";
  const issues = profile ? [...new Set([...profile.localIssues, ...profile.stateIssues, ...profile.nationalIssues].filter(Boolean))] : [];
  const back = place ? voicesPath(place.id) + "#voice-" + encodeURIComponent(user.id) : "/voices";
  return <div id="civic-resume" className="mx-auto max-w-5xl scroll-mt-32 space-y-5 pb-10 [overflow-wrap:anywhere]">
    <nav className="flex flex-wrap items-center justify-between gap-3 text-sm font-bold text-[var(--dd-blue)]">
      <Link className="inline-flex min-h-10 items-center gap-2 hover:underline" href={back}>
        <ArrowLeft size={16} aria-hidden /> {place ? place.name + " voices" : "Local voices"}</Link>
      <Link className="hover:underline" href="/voices?view=following">Following</Link>
    </nav>
    {query.change && <p className="dd-panel-muted p-4" role="status">
      {query.change === "followed" && state.following ? "You’re following " + user.name + ". New public work appears in Following."
        : query.change === "removed" && !state.following ? "You’ve unfollowed this person." : "Check your current follow status below."}
    </p>}
    <section className={"dd-panel overflow-hidden " + (profile?.profileTheme === "bright" ? "dd-night-palette" : profile?.profileTheme === "daylight" ? "dd-day-palette" : "")}>
      <div className="dd-inverse relative flex min-h-48 items-end overflow-hidden sm:min-h-56">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: 'url("' + banner + '")' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-[#061634] via-[#07152edb] to-[#07152e88]" />
        <div className="relative flex w-full flex-wrap items-center gap-4 p-5 sm:p-7">
          <ProfileImagePlaceholder name={user.name} size="lg" imageUrl={publicImage(profile?.profileImageUrl || user.avatarUrl)} />
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-white">Civic résumé · {trusted ? "Trusted voice" : "Resident"}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">{user.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white">
              <span>@{user.username}</span>
              {user.jurisdiction?.name && <span className="inline-flex items-center gap-1"><MapPin size={15} aria-hidden />{user.jurisdiction.name}</span>}
              {state.followers !== null && <span className="inline-flex items-center gap-1.5 font-bold"><Users size={16} aria-hidden />{state.followers.toLocaleString("en-US")} {state.followers === 1 ? "follower" : "followers"}</span>}
            </div>
          </div>
        </div>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          {state.own ? <Link className="dd-button-primary inline-flex min-h-11 items-center px-4 py-2 text-sm" href="/profile">Edit my profile</Link> :
            state.enabled ? <form action={changeVoiceFollow}>
              <input type="hidden" name="target" value={user.id} />
              <input type="hidden" name="view" value="profile" />
              {place && <input type="hidden" name="community" value={place.id} />}
              <input type="hidden" name="intent" value={state.following ? "unfollow" : "follow"} />
              <FormSubmitButton className={(state.following ? "dd-button-secondary" : "dd-button-primary") + " min-h-11 px-4 py-2 text-sm"}
                idleLabel={state.following ? "Unfollow" : "Follow " + user.name.split(" ")[0]} pendingLabel="Saving…" />
            </form> :
            <Link className="dd-button-primary inline-flex min-h-11 items-center px-4 py-2 text-sm" href={"/auth?next=" + encodeURIComponent(path)}>Sign in to follow</Link>}
          <SharePublicLink path={path} label="Copy résumé link" />
          <Link className="text-sm font-bold text-[var(--dd-blue)] hover:underline" href={"/people?q=" + encodeURIComponent(user.name)}>Find similar profiles</Link>
        </div>
        {user.bio && <p className="whitespace-pre-line leading-7 text-[var(--dd-secondary)]">{user.bio}</p>}
        {profile?.professionPublic && profile.profession && <p className="font-semibold">{profile.profession}</p>}
        {profile?.experiencePublic && profile.experience && <p className="whitespace-pre-line text-sm leading-6">{profile.experience}</p>}
        {issues.length > 0 && <div className="flex flex-wrap gap-2">{issues.map(issue =>
          <span key={issue} className="dd-chip inline-flex rounded-full px-3 py-1.5 text-sm">{issue}</span>)}</div>}
      </div>
    </section>
    <Suspense fallback={<p className="dd-panel p-6" role="status">Loading public contributions…</p>}>
      <CivicResume profileId={user.id} accountId={account.id} trusted={trusted} own={state.own} filter={query.work} page={query.page} />
    </Suspense>
  </div>;
}
