import { redirect } from "next/navigation";

import { getVoiceAccess } from "@/lib/voices/access";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getLatestCandidateDraftForUser, getRunForOfficeOpportunities } from "@/lib/candidates/drafts";

export default async function RunForOfficeDraftRedirectPage() {
  const currentUser = await getCurrentUser();

  const actor = await getVoiceAccess();
  if (!actor || actor.accountId !== currentUser.id) {
    redirect("/auth?next=%2Frun-for-office%2Fdraft");
  }

  const [draft, opportunities] = await Promise.all([
    getLatestCandidateDraftForUser(currentUser.id),
    getRunForOfficeOpportunities(currentUser),
  ]);

  if (draft) {
    redirect(`/run-for-office/races/${encodeURIComponent(draft.electionId)}`);
  }

  if (opportunities[0]) {
    redirect(`/run-for-office/races/${opportunities[0].electionId}`);
  }

  redirect("/run-for-office/races");
}
