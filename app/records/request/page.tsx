import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { isTopic, sourceTopics } from "@/lib/records/source-topics";
import { startingPoint } from "@/lib/records/request-routes";
import { RequestBuilder } from "./request-builder";

export const metadata = { title: "Request public records | Direct Your Democracy" };

export default async function RequestPage({ searchParams }: {
  searchParams: Promise<{ topic?: string; check?: string; communityId?: string }>;
}) {
  const params = await searchParams;
  const topic = isTopic(params.topic) ? params.topic : undefined;
  const initial = startingPoint(topic, params.check);
  const community = params.communityId === "carson-city" || params.communityId === "washoe-county" ? params.communityId : "";
  const back = topic ? sourceTopics[topic] : {
    name: "Accountability", href: "/accountability" + (community ? "?communityId=" + community : ""),
  };
  return <div className="mx-auto max-w-6xl space-y-5 pb-16 text-[color:var(--dd-text)]">
    <header className="space-y-2">
      <Link className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[color:var(--dd-blue)]" href={back.href}>
        <ArrowLeft size={16} aria-hidden />{back.name}
      </Link>
      <h1 className="dd-title">Request public records</h1>
      <p className="text-[color:var(--dd-muted)]">Find the right office, describe what you need and take your draft to the agency.</p>
      <p className="flex items-start gap-2 text-sm font-medium text-[color:var(--dd-teal)]">
        <LockKeyhole className="mt-0.5 shrink-0" size={15} aria-hidden />
        No sign-in needed. Your draft stays in this tab until you copy or download it. Only you can submit it.
      </p>
    </header>
    <RequestBuilder key={JSON.stringify([initial, community])} initial={initial} community={community} />
  </div>;
}
