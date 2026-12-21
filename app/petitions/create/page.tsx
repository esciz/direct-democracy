import { notFound, redirect } from "next/navigation";
import { IssuePetitionCreate } from "@/components/domain/petition-issues";
import { topicById } from "@/lib/issue-tracker/topics";

import { PetitionCreateForm } from "@/components/domain/petition-create-form";
import { PageIntro } from "@/components/ui/page-intro";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getOrganizationById } from "@/lib/organizations/store";
import { getIssuePickerOptions } from "@/lib/server/issues";

export const dynamic = "force-dynamic";

type CreatePetitionPageProps = {
  searchParams?: Promise<{
    issue?: string;
    communityId?: string;
    result?: string;
    error?: string;
    organizationId?: string;
    issueText?: string;
  }>;
};

export default async function CreatePetitionPage({ searchParams }: CreatePetitionPageProps) {
  const params = searchParams ? await searchParams : undefined;

  if (params?.issue !== undefined) {
    const topic = topicById(params.issue);
    if (!topic || params.organizationId !== undefined || params.issueText !== undefined ||
        (params.communityId !== undefined && params.communityId !== topic.communityId)) notFound();
    return <IssuePetitionCreate topic={topic} result={params.result} />;
  }

  const user = await getCurrentUser();
  if (!user.isVerifiedVoter) {
    redirect("/petitions?error=verification");
  }

  const organization = params?.organizationId ? await getOrganizationById(params.organizationId, user) : null;
  const issueOptions = await getIssuePickerOptions(user);

  return (
    <div className="space-y-6 py-8">
      <PageIntro
        eyebrow="Create Petition"
        title="Launch a jurisdiction petition"
        description={
          organization?.canManage
            ? `Publish an organization petition for ${organization.name}. Signature eligibility and co-sponsorship are tracked automatically.`
            : "Verified users can create petitions scoped to their current jurisdiction. Signature eligibility and co-sponsorship are tracked automatically."
        }
      />
      <PetitionCreateForm
        jurisdictionName={user.jurisdictionName}
        error={params?.error}
        organization={organization?.canManage ? organization : null}
        issueOptions={issueOptions}
        defaultIssueText={params?.issueText}
      />
    </div>
  );
}
