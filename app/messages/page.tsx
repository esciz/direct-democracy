import { Inbox, MailQuestion, Send } from "lucide-react";
import Link from "next/link";

import { PageIntro } from "@/components/ui/page-intro";
import { canUserMessagePublicFigures } from "@/lib/auth/guards";
import { getCurrentUser } from "@/lib/server/auth-session";

type MessagesPageProps = {
  searchParams?: Promise<{
    message?: string;
    messageError?: string;
    tab?: string;
  }>;
};

export default async function MessagesPage({ searchParams }: MessagesPageProps) {
  const currentUser = await getCurrentUser();
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const canStartNewConversation = currentUser.role === "official" || canUserMessagePublicFigures(currentUser);
  const activeTab =
    resolvedSearchParams?.tab === "requests" || resolvedSearchParams?.tab === "sent"
      ? resolvedSearchParams.tab
      : "inbox";

  const FolderIcon = activeTab === "inbox" ? Inbox : activeTab === "sent" ? Send : MailQuestion;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      <PageIntro
        eyebrow="Messages"
        title="Inbox"
        description="Find conversations with public officials and candidates."
        meta={<span className="dd-chip-warning rounded-full px-3 py-1 text-xs">Safe mode</span>}
        actions={
          canStartNewConversation ? (
            <Link
              href="/messages/new"
              className="dd-button-primary inline-flex items-center px-4 py-3 text-sm"
            >
              Write a Message
            </Link>
          ) : (
            <Link
              href={`/services?communityId=${currentUser.primaryCommunityId ?? "carson-city"}`}
              className="dd-button-primary inline-flex items-center px-4 py-3 text-sm"
            >
              Complete voter verification
            </Link>
          )
        }
      />

      {!canStartNewConversation ? (
        <section className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          Campus and event participation are open, but messaging officials or candidates unlocks only after voter verification.
        </section>
      ) : null}

      {resolvedSearchParams?.message === "requested" ? (
        <section className="rounded-2xl bg-[var(--dd-blue-soft)] p-4 text-sm leading-6 text-[var(--dd-text)]">
          Your message was sent as a request.
        </section>
      ) : null}
      {resolvedSearchParams?.messageError ? (
        <section className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          {resolvedSearchParams.messageError === "sender" && "Voter verification is required before starting a new direct message to an official or candidate."}
          {resolvedSearchParams.messageError !== "sender" && "That message action could not be completed."}
        </section>
      ) : null}

      <section className="space-y-4">
        <nav aria-label="Message folders" className="dd-filter-tabs w-fit">
          <Link href="/messages?tab=inbox" aria-current={activeTab === "inbox" ? "page" : undefined}>Inbox</Link>
          <Link href="/messages?tab=sent" aria-current={activeTab === "sent" ? "page" : undefined}>Sent</Link>
          <Link href="/messages?tab=requests" aria-current={activeTab === "requests" ? "page" : undefined}>Requests</Link>
        </nav>

        <section className="dd-panel p-4 sm:p-6">
          <div className="dd-icon"><FolderIcon aria-hidden className="size-5" /></div>
          <h2 className="mt-4 text-xl font-bold tracking-tight">
            {activeTab === "inbox" ? "Inbox" : activeTab === "sent" ? "Sent" : "Requests"}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--dd-muted)]">
            The conversation list is temporarily unavailable. Open a conversation from your notifications or use a saved link.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/messages/new" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
              Write a Message
            </Link>
            <Link href="/notifications" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
              Open notifications
            </Link>
          </div>
        </section>
      </section>
    </div>
  );
}
