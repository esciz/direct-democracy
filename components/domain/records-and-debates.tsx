import Link from "next/link";
import { ArrowRight, FileSearch, GitFork, MessagesSquare, Video } from "lucide-react";

export function RecordsAndDebates() {
  return (
    <section aria-labelledby="explore-resources">
      <h2 id="explore-resources" className="mb-3 text-xl font-bold tracking-tight">Explore an issue</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {[
          { href: "/records", icon: FileSearch, title: "Follow the money", text: "Check Washoe campaign filings and county grants, or trace Carson City payments." },
          { href: "/debates", icon: Video, title: "Watch a video debate", text: "Compare two responses, pick the stronger argument and join the discussion." },
          { href: "/challenge-my-view", icon: MessagesSquare, title: "Challenge my view", text: "Privately test your position against a counterargument, then compare evidence and shared goals." },
          { href: "/root-striker-lab", icon: GitFork, title: "Root Striker Lab", text: "Explore how political funding and policy choices may affect housing, health care and other issues in this experimental lab." },
        ].map(({ href, icon: Icon, title, text }) => (
          <Link key={href} href={href} prefetch={false} className="dd-tile group flex min-w-0 items-start gap-3 p-4 transition-colors hover:border-[var(--dd-blue)] sm:p-5">
            <span className="dd-icon" aria-hidden><Icon size={19} /></span>
            <div className="min-w-0 flex-1">
              <h3 className="font-bold tracking-tight text-[var(--dd-text)] group-hover:text-[var(--dd-blue)] group-focus-visible:underline">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">{text}</p>
            </div>
            <ArrowRight size={17} aria-hidden className="mt-1 shrink-0 text-[var(--dd-blue)]" />
          </Link>
        ))}
      </div>
    </section>
  );
}
