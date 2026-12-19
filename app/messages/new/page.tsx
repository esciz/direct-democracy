import { notFound } from "next/navigation";

import { GuidedMessageFlow } from "@/components/domain/guided-message-flow";
import { NewMessageForm } from "@/components/domain/new-message-form";
import { PageIntro } from "@/components/ui/page-intro";
import { canUserMessagePublicFigures } from "@/lib/auth/guards";
import { getCurrentUser } from "@/lib/server/auth-session";
import { canStartConversation, getGuidedMessageRecipients, getMessageComposerIssues, getMessagingSettings } from "@/lib/messages/store";
import { getOnboardingDraft } from "@/lib/server/onboarding";
import { canUserCreateInterviewRequest } from "@/lib/server/interviews";

type NewMessagePageProps = {
  searchParams?: Promise<{
    recipientUserId?: string;
    messageError?: string;
  }>;
};

export default async function NewMessagePage({ searchParams }: NewMessagePageProps) {
  const currentUser = await getCurrentUser();
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const [issues, onboardingDraft] = await Promise.all([getMessageComposerIssues(currentUser), getOnboardingDraft()]);
  const canMessage = currentUser.role === "official" || canUserMessagePublicFigures(currentUser);
  const canRequestInterview = canUserCreateInterviewRequest(currentUser);
  const registeredAddressApplies =
    onboardingDraft?.streetAddress &&
    (!onboardingDraft.accountEmail || onboardingDraft.accountEmail.toLowerCase() === currentUser.email.toLowerCase());
  const routingLocationInput = registeredAddressApplies
    ? `${onboardingDraft.streetAddress}, ${onboardingDraft.jurisdictionName || currentUser.jurisdictionName}`
    : currentUser.jurisdictionName;
  const routingContextLabel = registeredAddressApplies
    ? "Using your registered address on file for representative routing."
    : "Using your verified jurisdiction for representative routing. Exact subdistrict routing appears as boundary data is imported.";

  if (!resolvedSearchParams?.recipientUserId) {
    const recipients = await getGuidedMessageRecipients(currentUser, {
      locationInput: routingLocationInput,
      locationSourceLabel: registeredAddressApplies ? "Matched from your registered address on file" : "Matched from your verified jurisdiction",
    });

    return (
      <div className="mx-auto max-w-4xl space-y-5 pb-8 [overflow-wrap:anywhere]">
        <PageIntro
          eyebrow="New message"
          title="Write a message"
          description="Find a recipient by office or issue, then write your message."
        />
        {!canMessage ? (
          <section className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
            Voter verification is required before contacting officials or candidates directly. Campus participation and event activity stay open, but civic messaging unlocks after verification.
          </section>
        ) : null}
        {canMessage ? (
        <GuidedMessageFlow
          recipients={recipients}
          issues={issues.map((issue) => ({ id: issue.id, issueText: issue.issueText })).slice(0, 12)}
          canRequestInterview={canRequestInterview}
          routingContextLabel={routingContextLabel}
        />
        ) : null}
      </div>
    );
  }

  const eligibility = await canStartConversation(currentUser, resolvedSearchParams.recipientUserId);

  if (!eligibility.recipient) {
    notFound();
  }

  const settings = await getMessagingSettings(resolvedSearchParams.recipientUserId);
  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8 [overflow-wrap:anywhere]">
      <PageIntro
        eyebrow="New message"
        title={`Message ${eligibility.recipient.name}`}
        description="Verified residents can contact officials and candidates. Officials can also coordinate with one another."
      />

      {!eligibility.allowed ? (
        <section className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          {eligibility.reason === "followersOnly" && "This public figure only accepts first-time messages from followers."}
          {eligibility.reason === "jurisdictionOnly" && "This public figure only accepts first-time messages from people in the same jurisdiction."}
          {eligibility.reason === "sender" && "Voter verification is required before starting a new civic message to an official or candidate."}
          {eligibility.reason === "recipient" && "That recipient is not available for civic messaging."}
          {eligibility.reason === "profile" && "That profile cannot receive direct messages right now."}
        </section>
      ) : (
        <NewMessageForm
          recipientUserId={eligibility.recipient.id}
          recipientName={eligibility.recipient.name}
          recipientRole={eligibility.recipient.role === "official" ? "official" : "candidate"}
          recipientJurisdiction={eligibility.recipient.jurisdictionName}
          audienceRule={settings.audienceRule}
          title="Direct compose"
          allowInterviewRequests={canRequestInterview}
          issues={issues.map((issue) => ({ id: issue.id, issueText: issue.issueText })).slice(0, 12)}
        />
      )}
    </div>
  );
}
