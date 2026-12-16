import Link from "next/link";
import { ArrowUpRight, FileSearch, Video } from "lucide-react";

export function RecordsAndDebates() {
  return (
    <section aria-label="Follow local issues" className="grid gap-3 sm:grid-cols-2">
      {[
        { href: "/records", icon: FileSearch, title: "Follow the money", text: "Check Washoe campaign filings and county grants, or trace Carson City payments." },
        { href: "/debates", icon: Video, title: "Watch a video debate", text: "Compare two responses, pick the stronger argument and join the discussion." },
      ].map(({ href, icon: Icon, title, text }) => (
        <Link key={href} href={href} className="dd-panel flex items-start gap-3 rounded-3xl p-5 hover:border-cyan-300/40">
          <Icon className="mt-1 shrink-0 text-teal-200" size={21} aria-hidden />
          <div className="flex-1">
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-400">{text}</p>
          </div>
          <ArrowUpRight size={18} aria-hidden className="shrink-0 text-cyan-200" />
        </Link>
      ))}
    </section>
  );
}
