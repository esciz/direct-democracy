import Link from "next/link";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { publishCandidateDraft, saveCandidateDraft } from "@/lib/candidates/draft-actions";
import type { CandidateDraftSummary } from "@/types/domain";

type CandidateDraftEditorProps = {
  draft: CandidateDraftSummary;
  followerCount: number;
  endorsementCount: number;
  topIssues: string[];
  userName: string;
  trusted: boolean;
  hiddenProfile: boolean;
  pastRace: boolean;
  allowAnnouncement: boolean;
  revision: string;
  draftRevision: string;
  browserDraft: boolean;
  successState?: "draft" | "published" | null;
};

const fallbackPromises = [
  { id: "draft_blank_1", title: "", description: "", category: "" },
  { id: "draft_blank_2", title: "", description: "", category: "" },
  { id: "draft_blank_3", title: "", description: "", category: "" },
];

export function CandidateDraftEditor({
  draft,
  followerCount,
  endorsementCount,
  topIssues,
  userName,
  trusted, hiddenProfile, pastRace, allowAnnouncement, revision, draftRevision, browserDraft,
  successState,
}: CandidateDraftEditorProps) {
  const editablePromises = [...draft.campaignPromises, ...fallbackPromises].slice(0, 4);

  return (
    <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
      <section className="dd-panel p-4 sm:p-6">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-civic-700">Candidate preview</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">{userName}</h2>
        <p className="mt-2 text-sm text-slate-600">
          {draft.officeSought} · {draft.jurisdictionName}
        </p>
        <p className="mt-5 rounded-3xl bg-slate-50 p-5 text-sm leading-6 text-slate-700">
          {draft.bio?.trim() || "No campaign bio yet. Add a short explanation of what you care about and why you want to serve."}
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-3xl bg-civic-50 p-4">
            <p className="text-xs uppercase tracking-[0.16em] text-civic-700">Followers</p>
            <p className="mt-2 text-2xl font-semibold text-civic-900">{followerCount.toLocaleString()}</p>
          </div>
          <div className="rounded-3xl bg-slate-950 p-4 text-white">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-300">Endorsements</p>
            <p className="mt-2 text-2xl font-semibold">{endorsementCount}</p>
          </div>
          <div className="rounded-3xl bg-white p-4 ring-1 ring-slate-200">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Election</p>
            <p className="mt-2 text-sm font-semibold text-ink">{pastRace ? "Future election" : draft.electionTitle}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="rounded-3xl bg-slate-50 p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Top issues</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {topIssues.length ? (
                topIssues.map((issue) => (
                  <span key={issue} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    {issue}
                  </span>
                ))
              ) : (
                <span className="text-sm text-slate-500">Your saved issue priorities will appear here.</span>
              )}
            </div>
          </div>
          <div className="rounded-3xl bg-slate-50 p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Campaign promises</p>
            <div className="mt-3 space-y-3">
              {draft.campaignPromises.length ? (
                draft.campaignPromises.map((promise) => (
                  <div key={promise.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{promise.title}</p>
                      {promise.category ? (
                        <span className="rounded-full bg-civic-50 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-civic-700">
                          {promise.category}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{promise.description}</p>
                  </div>
                ))
              ) : (
                <div className="rounded-2xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">
                  No campaign promises yet. You can draft them here before making anything public.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="space-y-6">
        {successState === "draft" ? (
          <section className="rounded-[1.75rem] border border-civic-200 bg-civic-50 p-5 text-sm text-civic-900 shadow-card">
            Private draft saved to your account. Any existing announcement stays unchanged.
          </section>
        ) : null}

        <section className="dd-panel p-4 sm:p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-civic-700">Draft profile</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Draft your announcement</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Drafts are private to your account. Publishing shares your intent on Direct Democracy and does not file you for office.
          </p>

          <div className="dd-panel-muted mt-4 space-y-2 p-4 text-sm leading-6">
            {browserDraft && <p className="mb-3 font-semibold text-[var(--dd-amber)]">This older draft is stored in this browser only. Review it before saving a copy to your account or publishing.</p>}
            {pastRace && <p>This race has ended. Your announcement would refer to a future election for this office, with no date specified.</p>}
            {!trusted ? <Link className="font-semibold text-[var(--dd-blue)] hover:underline" href="/voices/review">
              Check trusted voice requirements for publishing
            </Link> : hiddenProfile ? <Link className="font-semibold text-[var(--dd-blue)] hover:underline" href="/profile#profile-visibility">
              Make your profile public before announcing
            </Link> : !allowAnnouncement ? <p>Public announcements are unavailable for this race.</p> :
              <p>Only your public name, office, jurisdiction, election timing, bio and commitments will appear on the announcements page.</p>}
            {revision && <Link className="block font-semibold text-[var(--dd-blue)] hover:underline" href="/voices/announcements">View or withdraw your announcement</Link>}
          </div>

          <form action={saveCandidateDraft} className="mt-6 space-y-4">
            <input type="hidden" name="electionId" value={draft.electionId} />
            <input type="hidden" name="draftRevision" value={draftRevision} />
            <input type="hidden" name="revision" value={revision} />
            <div className="grid gap-3">
              <label className="space-y-2">
                <span className="text-sm font-semibold text-ink">Campaign bio</span>
                <textarea
                  name="bio"
                  maxLength={1200}
                  rows={5}
                  defaultValue={draft.bio ?? ""}
                  placeholder="What would you want people in this race to know about you?"
                  className="w-full dd-input w-full min-w-0 px-3 py-3 text-base sm:text-sm"
                />
              </label>
              {editablePromises.map((promise, index) => (
                <div key={`${promise.id}-${index}`} className="grid gap-3 rounded-3xl bg-white p-4 ring-1 ring-slate-200">
                  <input
                    name={`promiseTitle${index}`}
                    defaultValue={promise.title}
                    aria-label={`Promise ${index + 1} title`}
                    maxLength={100}
                    placeholder="Promise title"
                    className="dd-input w-full min-w-0 px-3 py-3 text-base sm:text-sm"
                  />
                  <input
                    name={`promiseCategory${index}`}
                    defaultValue={promise.category ?? ""}
                    aria-label={`Promise ${index + 1} category`}
                    maxLength={60}
                    placeholder="Optional category"
                    className="dd-input w-full min-w-0 px-3 py-3 text-base sm:text-sm"
                  />
                  <textarea
                    name={`promiseDescription${index}`}
                    rows={3}
                    defaultValue={promise.description}
                    aria-label={`Promise ${index + 1} description`}
                    maxLength={400}
                    placeholder="Short description"
                    className="dd-input w-full min-w-0 px-3 py-3 text-base sm:text-sm"
                  />
                </div>
              ))}
            </div>
            {trusted && !hiddenProfile && allowAnnouncement && (
              <label className="flex items-start gap-3 text-sm leading-6">
                <input type="checkbox" name="consent" value="yes" className="mt-1 size-4 shrink-0" />
                I agree to publish this statement and the listed commitments under my public name, {userName}.
              </label>
            )}
            <div className="flex flex-wrap gap-3">
              <FormSubmitButton
                idleLabel={browserDraft ? "Save privately to my account" : "Keep as draft"}
                pendingLabel="Saving..."
                className="dd-button-secondary px-4 py-3 text-sm disabled:opacity-60"
              />
              {trusted && !hiddenProfile && allowAnnouncement && (
                <button type="submit" formAction={publishCandidateDraft} className="dd-button-primary px-4 py-3 text-sm">
                  {revision ? "Update announcement" : "Announce candidacy"}
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
