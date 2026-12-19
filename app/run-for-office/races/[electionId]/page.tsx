import Link from "next/link";
import { notFound } from "next/navigation";

import { CandidateDraftEditor } from "@/components/domain/candidate-draft-editor";
import { PageIntro } from "@/components/ui/page-intro";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getVoiceAccess } from "@/lib/voices/access";
import { announcementDay } from "@/lib/candidates/announcements";
import { readAnnouncements } from "@/lib/candidates/announcement-store";
import { buildDefaultCandidateDraft } from "@/lib/candidates/drafts";
import { getElectionById } from "@/lib/server/elections-context";
import { getUserProfileContent, getStructuredValueText } from "@/lib/profile/details";
import { getUserSocialSummary } from "@/lib/social/follows";

type RunForOfficeRaceDetailPageProps = {
  params: Promise<{
    electionId: string;
  }>;
  searchParams?: Promise<{
    saved?: string;
    edit?: string;
    error?: string;
  }>;
};

function getPreviewIssues(jurisdictionName: string, localIssues: string[], stateIssues: string[], nationalIssues: string[]) {
  if (jurisdictionName === "United States") {
    return nationalIssues.slice(0, 3);
  }

  if (jurisdictionName === "Nevada") {
    return stateIssues.slice(0, 3);
  }

  return localIssues.slice(0, 3);
}

export default async function RunForOfficeRaceDetailPage({ params, searchParams }: RunForOfficeRaceDetailPageProps) {
  const { electionId } = await params;
  const [currentUser, actor, election, resolvedSearchParams] = await Promise.all([
    getCurrentUser(), getVoiceAccess().catch(() => null), getElectionById(electionId), searchParams,
  ]);
  if (!election) notFound();
  if (!actor || currentUser.id !== actor.accountId) {
    const path = "/run-for-office/races/" + encodeURIComponent(election.id);
    return <div className="space-y-5">
      <PageIntro eyebrow="Run for Office" title={election.officeTitle}
        description={`${election.jurisdictionName} · ${election.title} · ${election.electionDate.slice(0, 10)}`} />
      <section className="dd-panel space-y-4 p-5">
        <p>Sign in to prepare a private draft for this office. Public announcements require trusted voice access.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={"/auth?next=" + encodeURIComponent(path)} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">Sign in to draft</Link>
          <Link href="/run-for-office/guide" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">Read the guide</Link>
          <Link href="/run-for-office/races" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">Back to races</Link>
        </div>
      </section>
    </div>;
  }
  const [draft, social, profileContent, rows] = await Promise.all([
    buildDefaultCandidateDraft(currentUser, electionId),
    getUserSocialSummary(currentUser.id, currentUser.followerCount).catch(() => ({ followerCount: currentUser.followerCount })),
    getUserProfileContent(currentUser.id),
    readAnnouncements().catch(() => null),
  ]);
  if (!draft) notFound();
  const published = rows?.find(row => row.accountId === actor.accountId && row.electionId === election.id);
  const publicDraft = published && (resolvedSearchParams?.edit === "public" || !draft.origin);
  const localIssues = profileContent.localIssues.map(getStructuredValueText);
  const stateIssues = profileContent.stateIssues.map(getStructuredValueText);
  const nationalIssues = profileContent.nationalIssues.map(getStructuredValueText);
  const previewIssues = getPreviewIssues(election.jurisdictionName, localIssues, stateIssues, nationalIssues);

  return (
    <div className="space-y-6 pb-8">
      <PageIntro
        eyebrow="Candidate preview"
        title={`Explore ${election.officeTitle}`}
        description="Prepare a private draft or announce your intent to run. Confirm filing dates with your election office."
        meta={
          <>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {election.jurisdictionName}
            </span>
            <span className="rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-civic-700">
              {new Date(`${election.electionDate.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </span>
          </>
        }
        actions={
          <Link
            href="/run-for-office/races"
            className="inline-flex rounded-full border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            Back to races
          </Link>
        }
      />

      {resolvedSearchParams?.error ? (
        <section className="rounded-[1.75rem] border border-orange-200 bg-orange-50 p-5 text-sm text-orange-900 shadow-card">
          {resolvedSearchParams.error === "consent" ? "Add a bio and confirm what will become public." :
            resolvedSearchParams.error === "privacy" ? "Your profile must be public to announce." :
            resolvedSearchParams.error === "length" ? "Shorten the draft before saving." :
            "The record changed or saving is unavailable. Review the latest version and try again."}
        </section>
      ) : null}

      <CandidateDraftEditor
        draft={{
          ...draft, officeSought: election.officeTitle, jurisdictionName: election.jurisdictionName,
          electionTitle: election.title, electionDate: election.electionDate,
          ...(publicDraft && published ? { bio: published.statement, campaignPromises: published.promises } : {}),
        }}
        trusted={actor.trusted}
        hiddenProfile={actor.anonymous}
        pastRace={!announcementDay(election)}
        allowAnnouncement={Boolean(rows) && !election.isCommunityVoteOnly}
        revision={published?.revision ?? ""}
        draftRevision={draft.origin === "account" ? draft.updatedAt : ""}
        browserDraft={draft.origin === "browser" && !publicDraft}
        followerCount={social.followerCount}
        endorsementCount={0}
        topIssues={previewIssues}
        userName={actor.name}
        successState={resolvedSearchParams?.saved === "draft" ? "draft" : null}
      />
    </div>
  );
}
