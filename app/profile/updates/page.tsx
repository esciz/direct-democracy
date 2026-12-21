import Link from "next/link";
import {Suspense} from "react";
import {IssueWatch} from "@/components/domain/issue-watch";

import { PageIntro } from "@/components/ui/page-intro";
import { getResidentRequestStatusesForUser } from "@/lib/cases/resident-intake-store";
import { getCitizenUpdateDigest } from "@/lib/citizen-actions/updates";
import { getCurrentUser } from "@/lib/server/auth-session";

function badgeClass(tone: "green" | "amber" | "slate" | "cyan") {
  const classes = {
    green: "bg-civic-50 text-[color:var(--dd-blue)]",
    amber: "bg-amber-50 text-[color:var(--dd-amber)]",
    slate: "bg-[var(--dd-panel-muted)] text-[color:var(--dd-secondary)]",
    cyan: "bg-cyan-50 text-[color:var(--dd-blue)]",
  };
  return `rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${classes[tone]}`;
}

function updateLabel(value: string) {
  return value.replaceAll("_", " ");
}

function formatDate(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(parsed);
}

function requestBadgeClass(value: string) {
  if (value === "public_answer_available") return badgeClass("green");
  if (value === "closed_or_rejected") return badgeClass("slate");
  if (value === "private_reviewed") return badgeClass("cyan");
  return badgeClass("amber");
}

export default async function ProfileUpdatesPage() {
  const user = await getCurrentUser();
  const [digest, residentRequests] = await Promise.all([getCitizenUpdateDigest(user), getResidentRequestStatusesForUser(user.id, 8)]);

  return (
    <div className="space-y-5">
      <PageIntro
        eyebrow="Watchlist Updates"
        title="What changed on your civic watchlist"
        description="Updates from the communities, decisions, projects, meetings, issues, cases and elections you follow."
        meta={
          <>
            <span className={badgeClass("cyan")}>{digest.totals.updatesGenerated} updates</span>
            <span className={badgeClass("green")}>{digest.totals.sourceBackedUpdates} source-backed</span>
            <span className={badgeClass(digest.totals.reviewNeededUpdates ? "amber" : "slate")}>{digest.totals.reviewNeededUpdates} need review</span>
          </>
        }
        actions={
          <Link href="/profile" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
            Back to profile
          </Link>
        }
      />

      <section className="dd-panel p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["Followed", digest.totals.followedItems],
            ["Updates", digest.totals.updatesGenerated],
            ["Source-backed", digest.totals.sourceBackedUpdates],
            ["Limited source", digest.totals.limitedSourceUpdates],
            ["Stale", digest.totals.staleFollowedItems],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{label}</p>
              <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{value}</p>
            </div>
          ))}
        </div>
      </section>

      <Suspense fallback={null}><IssueWatch/></Suspense>
      <section id="my-civic-requests" className="dd-panel p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="dd-kicker">My Civic Requests</p>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Questions and concerns you submitted</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[color:var(--dd-muted)]">
              These are private status summaries for your own submissions. Raw stories, private notes, and unverified details are not published here or on public pages.
            </p>
          </div>
          <Link href="/cases/submit" className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">
            Ask another question
          </Link>
        </div>

        {residentRequests.length ? (
          <div className="mt-6 space-y-4">
            {residentRequests.map((request) => (
              <article key={request.id} className="rounded-[1.35rem] border border-[color:var(--dd-border)] bg-white p-4">
                <div className="flex flex-wrap gap-2">
                  <span className={requestBadgeClass(request.privacyStatus)}>{updateLabel(request.privacyStatus)}</span>
                  <span className={badgeClass("cyan")}>{request.publicStatusLabel}</span>
                  <span className={badgeClass("slate")}>{request.routingStatusLabel}</span>
                  {request.hasSensitiveFlags ? <span className={badgeClass("amber")}>Sensitive review</span> : null}
                </div>
                <h3 className="mt-3 text-base font-semibold text-[color:var(--dd-text)]">{request.title}</h3>
                <div className="mt-2 grid gap-2 text-sm text-[color:var(--dd-muted)] md:grid-cols-3">
                  <p className="rounded-2xl bg-[var(--dd-panel-muted)] px-3 py-2">Submitted: {formatDate(request.submittedAt)}</p>
                  <p className="rounded-2xl bg-[var(--dd-panel-muted)] px-3 py-2">Community: {request.community ?? request.location ?? "Not provided"}</p>
                  <p className="rounded-2xl bg-[var(--dd-panel-muted)] px-3 py-2">Target: {request.targetType.replaceAll("_", " ")}</p>
                </div>
                <p className="mt-3 rounded-2xl bg-[var(--dd-panel-muted)] px-3 py-2 text-sm leading-6 text-[color:var(--dd-muted)]">{request.nextStep}</p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {request.publicAnswerHref ? (
                    <Link href={request.publicAnswerHref} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">
                      Open public answer
                    </Link>
                  ) : null}
                  {request.sourceUrl ? (
                    <Link href={request.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex rounded-full border border-[color:var(--dd-border)] bg-white px-4 py-2 text-sm font-semibold text-[color:var(--dd-secondary)] transition hover:border-civic-500 hover:text-[color:var(--dd-blue)]">
                      Source/contact
                    </Link>
                  ) : null}
                  <span className="text-xs text-[color:var(--dd-muted)]">{request.sourceLabel}</span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-3xl border border-dashed border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-5 text-sm leading-6 text-[color:var(--dd-muted)]">
            You have not submitted a civic request from this account yet. When you do, its private review status will appear here.
          </div>
        )}
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">Digest</p>
        <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Latest followed-item updates</h2>
        <p className="mt-2 text-sm leading-6 text-[color:var(--dd-muted)]">
          These cards explain why an item is on your radar and link back to the best available civic page or source-backed detail.
        </p>

        {digest.records.length ? (
          <div className="mt-6 space-y-4">
            {digest.records.map((record) => (
              <article key={record.id} className="rounded-[1.35rem] border border-[color:var(--dd-border)] bg-white p-4">
                <div className="flex flex-wrap gap-2">
                  <span className={badgeClass(record.sourceBacked ? "green" : "amber")}>{record.sourceBacked ? "Source-backed" : "Limited source"}</span>
                  <span className={badgeClass(record.needsReview ? "amber" : "slate")}>{record.needsReview ? "Needs review" : updateLabel(record.updateType)}</span>
                  <span className={badgeClass("cyan")}>{record.targetType}</span>
                </div>
                <h3 className="mt-3 text-base font-semibold text-[color:var(--dd-text)]">{record.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[color:var(--dd-muted)]">{record.summary}</p>
                <p className="mt-3 rounded-2xl bg-[var(--dd-panel-muted)] px-3 py-2 text-sm leading-6 text-[color:var(--dd-muted)]">{record.whyItMatters}</p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Link href={record.href} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">
                    Open item
                  </Link>
                  <span className="text-xs text-[color:var(--dd-muted)]">{record.sourceLabel}</span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-3xl border border-dashed border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-5 text-sm leading-6 text-[color:var(--dd-muted)]">
            No watchlist updates yet. Follow a community, decision, project, meeting, issue, case, or election to start this digest.
          </div>
        )}
      </section>
    </div>
  );
}
