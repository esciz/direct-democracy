"use client";

import { useRef, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, CalendarDays, LockKeyhole, PenLine, Users } from "lucide-react";
import { changeCampaign } from "@/lib/organizing/campaign-actions";
import type { Topic } from "@/lib/issue-tracker/topics";
import type { CivicSource } from "@/lib/organizing/sources";

const field = "dd-input mt-1.5 block w-full min-w-0 max-w-full px-3 py-2.5 text-base";
const label = "block min-w-0 text-sm font-semibold";
const hint = "text-sm leading-6 text-[var(--dd-muted)]";
const primary = "dd-button-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm";
const day = (date: string) => new Date(date + "T12:00Z").toLocaleDateString("en-US", {
  dateStyle: "medium", timeZone: "America/Los_Angeles",
});

type Props = {
  place: string; group: string; name: string; events: CivicSource[]; today: string;
  issues: Pick<Topic, "id" | "title" | "question">[]; initialIssue?: string;
};
type Draft = {
  issue?: string; title: string; goal: string; target: string; deadline: string; petition: string; meeting?: CivicSource;
};

function Meeting({ event }: { event: CivicSource }) {
  return <div className="dd-panel-muted space-y-1 p-4 text-sm leading-6">
    <p className="flex items-center gap-2 font-semibold">
      <CalendarDays size={16} aria-hidden />{day(event.date)}
    </p>
    <p className="font-bold">{event.title}</p>
    <p className={hint}>{event.detail}</p>
    <a href={event.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--dd-blue)] underline">
      View meeting details ↗
    </a>
  </div>;
}

function LaunchControls({ edit }: { edit: () => void }) {
  const { pending } = useFormStatus();
  return <div className="flex flex-col gap-3 sm:flex-row">
    <button type="button" onClick={edit} disabled={pending}
      className="dd-button-secondary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm">
      <PenLine size={16} aria-hidden />Edit campaign
    </button>
    <button type="submit" disabled={pending} className={primary}>
      {pending ? "Launching…" : "Launch campaign for members"}
    </button>
  </div>;
}

export function CampaignBuilder({ place, group, name, events, today, issues, initialIssue }: Props) {
  const [draft, setDraft] = useState<Draft>({ issue: initialIssue, title: "", goal: "", target: "", deadline: "", petition: "" });
  const [preview, setPreview] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { title, goal, target, deadline, petition, meeting } = draft;

  const issue = issues.find(item => item.id === draft.issue);

  function switchStep(review: boolean) {
    setPreview(review);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDraft({ ...draft, title: title.trim().replace(/\s+/g, " "), goal: goal.trim(),
      target: String(Number(target)), petition: petition.trim() });
    switchStep(true);
  }

  return <section className="dd-panel space-y-5 p-5 sm:p-7">
    <div className="space-y-2">
      <p className="dd-kicker flex items-center gap-2">
        <LockKeyhole size={14} aria-hidden />{preview ? "2 of 2 · Private preview" : "1 of 2 · Private draft"}
      </p>
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-xl font-bold">
        {preview ? "What members will see" : "What do you want to change?"}
      </h2>
      <p className={hint}>Your draft stays on this page until you launch it for <strong>{name}</strong>. Leaving the page clears it.</p>
    </div>

    {preview ? <form key="launch" action={changeCampaign} className="space-y-4">
      <input type="hidden" name="communityId" value={place} />
      <input type="hidden" name="group" value={group} />
      <input type="hidden" name="action" value="create" />
      {Object.entries({ issue: issue?.id, title, goal, target, deadline, petition, meeting: meeting?.id, meetingDate: meeting?.date })
        .map(([key, value]) => value ? <input key={key} type="hidden" name={key} value={value} /> : null)}
      <article className="space-y-4 border-y border-[var(--dd-border)] py-5">
        {issue && <p className="dd-kicker">Tracked issue · {issue.title}</p>}
        <h3 className="text-2xl font-bold leading-tight tracking-tight">{title}</h3>
        <p className="whitespace-pre-wrap leading-7">{goal}</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="dd-chip inline-flex items-center gap-2 rounded-full px-3 py-1.5">
            <Users size={16} aria-hidden />Seeking {Number(target).toLocaleString("en-US")} {target === "1" ? "supporter" : "supporters"}
          </span>
          {deadline && <span>Through {day(deadline)} · Pacific time</span>}
        </div>
        {meeting && <Meeting event={meeting} />}
        {petition && <div className="space-y-2">
          <h4 className="font-bold">Group petition</h4>
          <p className="whitespace-pre-wrap leading-7">{petition}</p>
          <p className={hint}>Supporting the campaign and signing the petition are separate choices.</p>
        </div>}
      </article>
      <p className={hint}>Current and future members can see this campaign and participation totals. Individual choices stay private. Launching adds an in-app update for members who follow campaigns.</p>
      <p className={hint}>The title, goal, supporter target, deadline{issues.length > 0 && ", issue link"} and petition text are fixed at launch. You can update the meeting later.</p>
      <LaunchControls edit={() => switchStep(false)} />
    </form> : <form key="draft" onSubmit={review} className="grid min-w-0 gap-4">
      {/* Only the reviewed form has named controls or a server action. */}
      {issues.length > 0 && <div className="min-w-0 space-y-2">
        <label className={label}>Tracked issue · optional
          <select className={field} value={issue?.id ?? ""}
            onChange={e => setDraft({ ...draft, issue: e.target.value })}>
            <option value="">No linked issue</option>
            {issues.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        {issue && <div className="dd-panel-muted space-y-1 p-4">
          <p className="text-sm font-semibold leading-6">{issue.question}</p>
          <p className={hint}>What should the group ask for? Members can find this campaign from the issue tracker and follow related agendas.</p>
        </div>}
      </div>}
      <label className={label}>Campaign title
        <input className={field} required minLength={3} maxLength={120} value={title}
          placeholder={issue ? "Questions about " + issue.title : "Keep the evening bus running"}
          onChange={e => {
            const value = e.target.value;
            e.target.setCustomValidity(value.trim().replace(/\s+/g, " ").length < 3 ? "Use at least 3 characters." : "");
            setDraft({ ...draft, title: value });
          }} />
      </label>
      <label className={label}>What should the decision makers do?
        <textarea className={field} required rows={3} minLength={12} maxLength={600} value={goal}
          placeholder={issue ? "Name the decision maker, the request and how members can check the response." : "Ask the transit board to fund the last bus home through the next budget year."}
          onChange={e => {
            e.target.setCustomValidity(e.target.value.trim().length < 12 ? "Describe the goal in at least 12 characters." : "");
            setDraft({ ...draft, goal: e.target.value });
          }} />
      </label>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className={label}>Supporter target
          <input className={field} type="number" inputMode="numeric" required min={1} max={1000000} step={1}
            value={target} onChange={e => setDraft({ ...draft, target: e.target.value })} placeholder="50" />
        </label>
        <label className={label}>Deadline · optional, Pacific time
          <input className={field} type="date" min={today} value={deadline}
            onChange={e => setDraft({ ...draft, deadline: e.target.value })} />
        </label>
      </div>
      <div className="min-w-0 space-y-2">
        <label className={label}>Public meeting · optional
          <select className={field} disabled={!events.length} value={meeting?.id ?? ""}
            onChange={e => setDraft({ ...draft, meeting: events.find(item => item.id === e.target.value) })}>
            <option value="">{events.length ? "Choose a meeting or add one later" : "No upcoming meetings listed"}</option>
            {events.map(item => <option key={item.id} value={item.id}>{day(item.date)} · {item.title}</option>)}
          </select>
        </label>
        {meeting && <Meeting event={meeting} />}
        <p className={hint}>{issue ? "Check the agenda before linking a meeting. Members can RSVP and volunteer to give public comment separately." : "Link a meeting so members can RSVP and follow the decision."}</p>
      </div>
      <div className="space-y-2">
        <label className={label}>Group petition · optional
          <textarea className={field} rows={3} minLength={12} maxLength={1200} value={petition}
            placeholder="Write the exact statement members can sign."
            onChange={e => {
              const value = e.target.value;
              e.target.setCustomValidity(value && value.trim().length < 12 ? "Write at least 12 characters or leave this blank." : "");
              setDraft({ ...draft, petition: value });
            }} />
        </label>
        <p className={hint}>Signatures show informal support within this group. They have no effect on government petitions or official votes.</p>
      </div>
      <button type="submit" className={primary + " sm:justify-self-start"}>Preview campaign <ArrowRight size={16} aria-hidden /></button>
    </form>}
  </section>;
}
