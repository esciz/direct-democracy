import styles from "./records.module.css";
import Link from "next/link";
import areas from "@/data/seed/timeline-jurisdictions.json";
import { ArrowUpRight, ChartBar, FilePlus2, Files, FileCheck2, History, Users } from "lucide-react";

export function AccountabilityTabs({ view, communityId }: {
  view: "spending" | "campaigns" | "timeline" | "records" | "promises"; communityId?: string;
}) {
  const choices = [
    ["spending", "Spending", "Where money goes", ChartBar, "/accountability"],
    ["campaigns", "Campaigns", "Who gives money?", Users, "/accountability?view=campaigns"],
    ["timeline", "Timeline", "Follow a decision", History, "/accountability?view=timeline"],
    ["promises", "Promises", "Check follow-through", FileCheck2, "/credibility"],
    ["records", "Records", "Search eight collections", Files, "/records"],
  ] as const;
  return <header className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div>
        <p className="dd-kicker">{view === "promises" ? "Nevada · " : ""}{areas.map(a => a.name).join(" · ")}</p>
        <h1 className="dd-title mt-1">Accountability</h1>
      </div>
      <nav aria-label="Follow up with local government" className="flex flex-wrap gap-x-3 text-sm font-semibold text-[color:var(--dd-blue)] sm:gap-x-5">
        <Link className="dd-button-primary inline-flex items-center gap-2 px-3 py-2" href={"/records/request" + (communityId ? "?communityId=" + encodeURIComponent(communityId) : "")}>
          <FilePlus2 size={17} aria-hidden />Request records
        </Link>
        {([["Officials", "/officials"], ["Tracked votes", "/actions?outcome=1"], ["Elections", "/elections"], ["Data health", "/data-health"]] as const).map(([label, href]) =>
          <Link key={href} href={href} className="inline-flex min-h-10 items-center gap-1 underline-offset-4 hover:underline">{label}<ArrowUpRight size={14} aria-hidden /></Link>
        )}
      </nav>
    </div>
    <nav aria-label="Accountability" className={styles.tabs + " dd-tile"}>
      {choices.map(([id, label, hint, Icon, href]) => <Link key={id}
        href={href + (communityId ? (href.includes("?") ? "&" : "?") + "communityId=" + encodeURIComponent(communityId) : "")}
        aria-current={id === view ? "page" : undefined}
        className={styles.tab}>
        <span className="dd-icon"><Icon size={20} aria-hidden /></span>
        <span>{label}<span className="hidden text-[13px] font-medium lg:block">{hint}</span></span>
      </Link>)}
    </nav>
  </header>;
}
