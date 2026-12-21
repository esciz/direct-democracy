import Link from "next/link";
import { MessagesSquare, Newspaper, Video } from "lucide-react";
import type { NewsQuestion as Prompt } from "@/lib/news/featured";

const link = "dd-button-secondary inline-flex min-h-10 items-center gap-2 px-3 py-2 text-sm";

export function NewsQuestion({ story, surface, canRecord = false, guest = false }: {
  story: Prompt;
  surface: "discussion" | "video";
  canRecord?: boolean;
  guest?: boolean;
}) {
  return <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]" data-news-question={story.slug}>
    <p className="dd-kicker">{story.jurisdictionName} · Public question · Story from {new Date(story.publishedAt).toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles",
    })}</p>
    <h2 className="max-w-4xl text-xl font-bold leading-snug tracking-tight sm:text-2xl">{story.question}</h2>
    <p className="max-w-3xl text-sm leading-6 text-[var(--dd-muted)] sm:text-base">{story.context}</p>
    {surface === "video" && <div className="grid gap-2 sm:grid-cols-2">
      {[story.sideA, story.sideB].map((side, index) => <div key={side} className="dd-panel-muted p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--dd-muted)]">Position {index ? "B" : "A"}</p>
        <p className="mt-1 font-semibold">{side}</p>
      </div>)}
    </div>}
    <div className="flex flex-wrap gap-2">
      <Link className={link} href={story.storyHref}><Newspaper size={16} aria-hidden />Read story and sources</Link>
      {surface === "video" && <Link className={link} href={story.discussionHref}>
        <MessagesSquare size={16} aria-hidden />Join the text debate
      </Link>}
      {(surface === "discussion" || canRecord) && <Link className={link} href={story.debateHref}>
        <Video size={16} aria-hidden />{canRecord ? "Start a video response" : "Video debate prompt"}
      </Link>}
      {surface === "video" && guest && <Link className={link} href={"/auth?next=" + encodeURIComponent(story.debateHref)}>
        Sign in to check video access
      </Link>}
    </div>
  </div>;
}

export function MoreNewsQuestions({ stories, surface }: { stories: Prompt[]; surface: "discussion" | "video" }) {
  if (!stories.length) return null;
  return <details className="dd-panel min-w-0 p-4 [overflow-wrap:anywhere]">
    <summary className="cursor-pointer font-semibold text-[var(--dd-blue)]">More questions in the news ({stories.length})</summary>
    <ul className="mt-2 max-h-80 divide-y divide-[var(--dd-border)] overflow-y-auto">
      {stories.map(story => <li key={story.topicId}>
        <Link className="block py-3 text-sm font-semibold leading-6 hover:underline" prefetch={false}
          href={surface === "discussion" ? story.discussionHref : story.debateHref}>{story.question}</Link>
      </li>)}
    </ul>
  </details>;
}
