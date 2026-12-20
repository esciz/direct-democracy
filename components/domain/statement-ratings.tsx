import Link from "next/link";
import { ArrowUpRight, ChartNoAxesColumn, Flag, NotebookPen } from "lucide-react";

import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { participationMember } from "@/lib/participation/member";
import { readCollection } from "@/lib/participation/storage";
import { changeStatementRating } from "@/lib/statements/actions";
import { choiceKeys, choices, emptyRatings, ratingKey, ratingView, type RatingSummary } from "@/lib/statements/ratings";
import { statementHref, statementId, type CivicStatement } from "@/lib/statements/subject";

const primary = "dd-button-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm disabled:opacity-60";
const secondary = "dd-button-secondary inline-flex items-center gap-2 px-3 py-2 text-sm disabled:opacity-60";
const bars = {
  supports: "bg-[var(--dd-teal)]",
  contradicts: "bg-[var(--dd-amber)]",
  mixed: "bg-[var(--dd-purple)]",
  insufficient: "bg-[var(--dd-muted)]",
};
const messages: Record<string, string> = {
  saved: "Your rating and citation are public. You can change or withdraw them here.",
  withdrawn: "Your rating and evidence were withdrawn.",
  reported: "Flag recorded for moderator review.",
  moderated: "Evidence review updated.",
  held: "Changes saved. Your evidence stays hidden until a moderator restores it.",
};
const errors: Record<string, string> = {
  signin: "Sign in with a confirmed email to participate.",
  self: "You can’t rate your own statement or moderate your own entry.",
  choice: "Choose how the evidence relates to this statement.",
  citation: "Link to a specific public HTTPS document or a public page on Direct Democracy. Remove private or temporary access links.",
  reason: "Write 12 to 400 characters about the evidence. Leave out contact information.",
  stale: "This entry changed. Review the latest version before trying again.",
  restricted: "This action is unavailable for your account.",
  failed: "We couldn’t confirm the change. Check your rating before trying again.",
};

function Target({ path, revision, intent }: { path: string; revision: string; intent?: string }) {
  return <>
    <input type="hidden" name="path" value={path} />
    <input type="hidden" name="revision" value={revision} />
    {intent && <input type="hidden" name="intent" value={intent} />}
  </>;
}

function Distribution({ summary }: { summary: RatingSummary }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="dd-icon"><ChartNoAxesColumn size={21} aria-hidden /></span>
        <h3 className="text-lg font-bold">{summary.total.toLocaleString("en-US")} {summary.total === 1 ? "rating" : "ratings"}</h3>
      </div>
      <dl className="mt-5 space-y-4">
        {choiceKeys.map(choice => {
          const count = summary[choice];
          const percent = summary.total ? 100 * count / summary.total : 0;
          return (
            <div key={choice} className="relative text-sm font-semibold">
              <dt className="pr-16">{choices[choice]}</dt>
              <dd>
                <span className="absolute right-0 top-0 tabular-nums">{count.toLocaleString("en-US")}</span>
                <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--dd-border)]">
                  <div className={`h-full rounded-full ${bars[choice]}`} style={{ width: percent + "%" }} />
                </div>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-4 text-sm leading-6 text-[var(--dd-muted)]">
        {summary.total ? "Each member has one rating. The counts describe how members assessed the evidence for this statement." : "No public ratings yet. The first assessment will appear here with its source."}
      </p>
    </div>
  );
}

type View = ReturnType<typeof ratingView>;

function RatingForm({ path, view }: { path: string; view: View }) {
  return (
    <div className="dd-panel-muted space-y-4 p-4">
      <h3 className="flex items-center gap-2 font-bold"><NotebookPen size={18} aria-hidden />{view.mine ? "Your rating" : "Add your evidence"}</h3>
      {view.held && <p className="dd-chip-warning rounded-xl p-3 text-sm">A moderator hid your rating. Changes stay private pending review.</p>}
      <form action={changeStatementRating} className="space-y-4">
        <Target path={path} revision={view.revision} intent="rate" />
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">What does your source show?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {choiceKeys.map(choice => (
              <label key={choice} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--dd-control-border)] bg-[var(--dd-panel)] p-2.5 text-sm font-medium has-[:checked]:border-[var(--dd-blue)] has-[:checked]:bg-[var(--dd-blue-soft)]">
                <input type="radio" className="size-4 shrink-0" required name="choice" value={choice} defaultChecked={view.mine?.choice === choice} />
                {choices[choice]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-semibold">
          Public source
          <input className="dd-input mt-2 w-full min-w-0 px-3 py-2 text-base sm:text-sm" type="text" inputMode="url"
            autoComplete="off" spellCheck={false} name="citation" required maxLength={800} defaultValue={view.mine?.citation}
            placeholder="https://… or /records?…" aria-describedby="evidence-privacy" />
        </label>
        <label className="block text-sm font-semibold">
          Why does this source matter?
          <textarea className="dd-input mt-2 w-full min-w-0 px-3 py-2 text-base sm:text-sm" rows={3}
            required minLength={12} maxLength={400} name="reason" defaultValue={view.mine?.reason}
            placeholder="Point to a page, figure or timestamp. Explain what it shows or leaves open." aria-describedby="evidence-privacy" />
        </label>
        <p id="evidence-privacy" className="text-xs leading-5 text-[var(--dd-muted)]">
          Your rating, link and explanation (12–400 characters) will be public. Your name stays hidden. Omit personal details and private links.
        </p>
        <FormSubmitButton className={primary} idleLabel={view.mine ? "Update rating" : "Publish rating"} pendingLabel="Saving…" />
      </form>
    </div>
  );
}

function Evidence({ entry, path, signedIn }: { entry: View["entries"][number]; path: string; signedIn: boolean }) {
  const source = entry.citation.startsWith("/") ? "Direct Democracy" + entry.citation : entry.citation.slice("https://".length);
  return (
    <li className="dd-tile space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="dd-chip rounded-full px-3 py-1 text-xs">{choices[entry.choice]}</span>
        {entry.mine && <span className="text-xs font-bold text-[var(--dd-teal)]">Your evidence</span>}
        {entry.hidden && <span className="dd-chip-warning rounded-full px-3 py-1 text-xs">Hidden from public view</span>}
        {entry.reportCount > 0 && <span className="dd-chip-warning rounded-full px-3 py-1 text-xs">{entry.reportCount} flagged for review</span>}
      </div>
      <p className="whitespace-pre-wrap text-sm leading-6">{entry.reason}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a target="_blank" rel="nofollow ugc noopener noreferrer" href={entry.citation} title={entry.citation}
          className="inline-flex min-h-10 min-w-0 items-center gap-1 text-sm font-bold text-[var(--dd-blue)] hover:underline">
          <span className="min-w-0 [overflow-wrap:anywhere]">View source · {source.length > 74 ? source.slice(0, 71) + "…" : source}</span><ArrowUpRight size={15} className="shrink-0" aria-hidden />
        </a>
        {signedIn && !entry.mine && (
          <form action={changeStatementRating} className="flex flex-wrap items-center gap-2">
            <Target path={path} revision={entry.revision} />
            {entry.canModerate ? <>
              {!entry.hidden && entry.reportCount > 0 && <button name="intent" value="dismiss" className={secondary}>Dismiss reports</button>}
              <button name="intent" value={entry.hidden ? "restore" : "hide"} className={secondary}>{entry.hidden ? "Restore rating" : "Hide rating"}</button>
            </> : entry.reported ? <span className="text-sm text-[var(--dd-muted)]">Reported</span> :
              <button name="intent" value="report" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--dd-muted)] hover:underline"><Flag size={15} aria-hidden />Report abuse</button>}
          </form>
        )}
      </div>
    </li>
  );
}

export async function StatementRatings({ statement, status = "" }: { statement: CivicStatement; status?: string }) {
  const path = statementHref(statement);
  const id = statementId(statement);
  const [actor, data] = await Promise.all([
    participationMember().catch(() => null),
    readCollection(ratingKey(id), emptyRatings).catch(() => null),
  ]);
  const error = Object.hasOwn(errors, status) ? errors[status] : "";
  const message = Object.hasOwn(messages, status) ? messages[status] : "";
  const view = data && ratingView(data, id, statement, actor);
  return (
    <section id="ratings" aria-labelledby="ratings-heading" className="dd-panel scroll-mt-24 space-y-5 p-4 sm:p-6">
      <div>
        <p className="dd-kicker">Community evidence</p>
        <h2 id="ratings-heading" className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">How does the evidence compare?</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--dd-muted)]">
          {statement.form === "summary" ? "Does the cited record support this summary of the speaker’s position? A stated goal does not establish that it was achieved." : "Compare verifiable details with a specific record. Preferences express a view, and future promises remain unproven."}
        </p>
      </div>
      {error && <p role="alert" className="dd-chip-warning rounded-xl p-3 text-sm">{error}</p>}
      {message && <p role="status" className="dd-chip-accent rounded-xl p-3 text-sm">{message}</p>}
      {!view ? <p className="dd-panel-muted p-4 text-sm">Ratings are temporarily unavailable. Try reloading this statement.</p> : <>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Distribution summary={view.summary} />
          <div className="min-w-0 space-y-3">
            {!actor ? (
              <div className="dd-panel-muted space-y-3 p-4">
                <h3 className="font-bold">Add a source</h3>
                <p className="text-sm leading-6 text-[var(--dd-muted)]">Sign in with a confirmed email to rate this statement or report abusive evidence.</p>
                <Link href={"/auth?next=" + encodeURIComponent(path)} className={primary}>Sign in to participate</Link>
              </div>
            ) : view.ownStatement ?
              <p className="dd-panel-muted p-4 text-sm">You can read the evidence and report abuse. Authors cannot rate their own statements.</p> :
              <RatingForm path={path} view={view} />}
            {view.mine && <form action={changeStatementRating}>
              <Target path={path} revision={view.revision} intent="withdraw" />
              <FormSubmitButton className={secondary} idleLabel="Withdraw my rating" pendingLabel="Withdrawing…" />
            </form>}
          </div>
        </div>
        {view.entries.length > 0 && <div className="space-y-3 border-t border-[var(--dd-border)] pt-5">
          <h3 className="text-lg font-bold">Evidence from members</h3>
          <ul className="space-y-3">
            {view.entries.map(entry => <Evidence key={entry.revision} path={path} entry={entry} signedIn={Boolean(actor)} />)}
          </ul>
        </div>}
      </>}
    </section>
  );
}
