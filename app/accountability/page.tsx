import { getDefaultCommunityForUser } from "@/lib/community/communities";
import { isGuestUser } from "@/lib/auth/session";
import { getCurrentSessionUser } from "@/lib/server/auth-session";
import RecordsPage from "../records/page";

// A distinct route keeps client-side community switches and search parameters
// in sync. Existing links to individual collections still open those records.
export default async function AccountabilityPage({ searchParams }: Parameters<typeof RecordsPage>[0]) {
  const params = await searchParams;
  const view = params.view === "timeline" || params.view === "campaigns" ? params.view : params.q ? "records" : "spending";
  let communityId = params.communityId;
  if (!communityId && !params.section) {
    const user = await getCurrentSessionUser();
    const home = user && !isGuestUser(user) ? getDefaultCommunityForUser(user) : null;
    if (home?.scope === "local") communityId = home.id;
  }
  return <RecordsPage searchParams={Promise.resolve({ ...params, communityId, view })} />;
}
