import Link from "next/link";
import areas from "@/data/seed/timeline-jurisdictions.json";
import { ArrowUpRight, ChartBar, Files, History, Users } from "lucide-react";

export function AccountabilityTabs({ view, communityId }: {
  view: "spending" | "campaigns" | "timeline" | "records"; communityId?: string;
}) {
  const choices = [
    ["spending", "Spending", "Where money goes", ChartBar, "/accountability"],
    ["campaigns", "Campaigns", "Who gives money?", Users, "/accountability?view=campaigns"],
    ["timeline", "Timeline", "Follow a decision", History, "/accountability?view=timeline"],
    ["records", "Records", "Search eight collections", Files, "/records"],
  ] as const;
  return <header className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-teal-200">{areas.map(a => a.name).join(" · ")}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Accountability</h1>
      </div>
      <nav aria-label="Follow up with local government" className="flex flex-wrap gap-x-3 text-sm font-semibold text-cyan-200 sm:gap-x-5">
        {([["Officials", "/officials"], ["Tracked votes", "/actions?outcome=1"], ["Elections", "/elections"]] as const).map(([label, href]) =>
          <Link key={href} href={href} className="inline-flex min-h-10 items-center gap-1 hover:underline">{label}<ArrowUpRight size={14} aria-hidden /></Link>
        )}
      </nav>
    </div>
    <nav aria-label="Accountability" className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-700 bg-slate-950/60 p-1 sm:gap-2 sm:p-1.5">
      {choices.map(([id, label, hint, Icon, href]) => <Link key={id}
        href={href + (communityId ? (href.includes("?") ? "&" : "?") + "communityId=" + encodeURIComponent(communityId) : "")}
        aria-current={id === view ? "page" : undefined}
        className={"flex flex-col items-center justify-center gap-1 rounded-xl py-3 text-[11px] font-bold min-[370px]:text-xs sm:flex-row sm:gap-2 sm:text-base " +
          (id === view ? "bg-teal-200 text-slate-950" : "text-slate-200 hover:bg-slate-800")}>
        <Icon size={20} aria-hidden />
        <span>{label}<span className="hidden text-sm font-medium opacity-90 lg:block">{hint}</span></span>
      </Link>)}
    </nav>
  </header>;
}
