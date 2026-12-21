import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { isTopic, sourceTopics } from "@/lib/records/source-topics";
import { SourceForm } from "./source-form";

export const metadata = {title:"Share a public record | Direct Your Democracy"};
export default async function SupplyPage({searchParams}:{searchParams:Promise<{topic?:string;ref?:string}>}) {
  const {topic,ref} = await searchParams;
  if (!isTopic(topic)) notFound();
  const info = sourceTopics[topic];
  const initial = typeof ref==="string" && ref.length<=140 ? ref : "";
  return <div className="mx-auto max-w-2xl space-y-4 pb-10 text-[color:var(--dd-text)]">
    <Link className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[color:var(--dd-blue)]" href={info.href}>
      <ArrowLeft size={16} aria-hidden /> {info.name}
    </Link>
    <section className="dd-panel space-y-6 rounded-3xl p-5 sm:p-8">
      <div className="space-y-2">
        <p className="dd-kicker">Accountability · No account needed</p>
        <h1 className="text-3xl font-bold tracking-tight">Share a public record</h1>
        <p className="leading-6 text-[color:var(--dd-muted)]">{info.help}</p>
      </div>
      <SourceForm key={topic+initial} topic={topic} initial={initial}/>
    </section>
  </div>;
}
