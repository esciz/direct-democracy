import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { IssuePetitionList } from "@/components/domain/petition-issues";
import { communityName, topicById, topicHref } from "@/lib/issue-tracker/topics";
import { petitionsHref } from "@/lib/petitions/issue-petitions";

export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ issueId: string }>;
  searchParams: Promise<{ communityId?: string; result?: string }>;
};

export default async function PetitionBoard({ params, searchParams }: Props) {
  const topic = topicById((await params).issueId);
  const query = await searchParams;
  if (!topic || (query.communityId !== undefined && query.communityId !== topic.communityId)) notFound();
  if (!query.communityId) redirect(petitionsHref(topic));

  return <div className="mx-auto max-w-3xl space-y-5 py-8">
    <Link className="font-semibold text-[var(--dd-blue)]" href={topicHref(topic)}>← Back to issue</Link>
    <header className="space-y-2">
      <p className="dd-kicker">{communityName(topic)} · Community petitions</p>
      <h1 className="dd-title">{topic.title}</h1>
      <p>{topic.question}</p>
      <p className="text-sm leading-6 text-[var(--dd-muted)]">Only the petition text, publication date and count are public. We check local voter eligibility when you sign. Each profile counts once until the signer removes their signature. These petitions stay on this site and have no official ballot or filing effect.</p>
    </header>
    <IssuePetitionList topic={topic} result={query.result} />
  </div>;
}
