import Link from "next/link";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { PageIntro } from "@/components/ui/page-intro";
import { getCommunityById } from "@/lib/community/communities";
import { publishedQuestions } from "@/lib/news/public";
import { discussionTopics, emptyBoard, square } from "@/lib/participation/forum";
import { readCollection } from "@/lib/participation/storage";
import { prisma } from "@/lib/prisma";
import { getVoiceAccess } from "@/lib/voices/access";
import { requestPrefix } from "@/lib/voices/policy";
import { decideVoiceReview, requestVoiceReview } from "./actions";

export const metadata = { title: "Trusted voice review" };

const button = "dd-button-primary inline-flex items-center px-4 py-2 text-sm";
const secondary = "dd-button-secondary inline-flex items-center px-4 py-2 text-sm";

async function ReviewQueue({ reviewer }: { reviewer: string }) {
  const rows = await prisma.identityTrustedCitizenGrant.findMany({
    where: {
      id: { startsWith: requestPrefix }, status: { in: ["pending", "active"] },
      accountId: { not: reviewer }, revokedAt: null, suspendedAt: null,
    },
    select: {
      id: true, grantReason: true, status: true, grantedAt: true,
      account: { select: { name: true, userId: true } },
    },
    orderBy: [{ status: "desc" }, { grantedAt: "asc" }],
  });
  return (
    <section className="dd-panel space-y-4 p-4 sm:p-6">
      <p className="dd-kicker">Administrator review</p>
      <h2 className="text-xl font-bold">Requests and active grants</h2>
      <p className="text-sm leading-6 text-[var(--dd-muted)]">Check the original contribution and authorship before approving. A request alone proves neither. Approval enables video debates and public announcements for verified accounts.</p>
      {!rows.length && <p className="text-sm">No requests to review.</p>}
      {rows.map(row => (
        <article key={row.id} className="dd-panel-muted space-y-3 p-4">
          <p className="text-xs font-semibold capitalize">{row.status} · {row.grantedAt.toISOString().slice(0, 10)}</p>
          <h3 className="font-bold">{row.account.name}</h3>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{row.grantReason}</p>
          <form action={decideVoiceReview} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={row.id} />
            {row.account.userId && <Link className={secondary} href={"/citizens/" + encodeURIComponent(row.account.userId)}>Public profile</Link>}
            {row.status === "pending" ? <>
              <button className={button} name="decision" value="approve">Approve</button>
              <button className={secondary} name="decision" value="decline">Decline</button>
            </> : <button className={secondary} name="decision" value="revoke">Revoke grant</button>}
          </form>
        </article>
      ))}
    </section>
  );
}

export default async function VoiceReviewPage({ searchParams }: { searchParams: Promise<{ error?: string; review?: string; example?: string; communityId?: string }> }) {
  const [actor, params] = await Promise.all([getVoiceAccess().catch(() => null), searchParams]);
  const place = getCommunityById(params.communityId);
  let example = "";
  if (actor?.canRequest && place && params.example) {
    const board = await readCollection("forum-" + place.id, emptyBoard).catch(() => null);
    const reply = board?.replies.find(row => row.author === actor.profileId && row.id === params.example);
    const published = reply && reply.topic !== square ? await publishedQuestions(place.id) : [];
    const topic = board && discussionTopics(board, place.id, published).find(t => t.id === reply?.topic);
    if (reply && (reply.topic === square || topic?.groups.length === 0)) {
      example = "/discussions?communityId=" + place.id + "&topic=" + reply.topic + "#reply-" + reply.id + "\n" +
        reply.text.slice(0, 220) + "\n";
    }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-8">
      <PageIntro eyebrow="Local voices" title="Trusted voice review"
        description="Request access to publish video arguments and announce a run for office. A reviewer checks a contribution you made and how you handled evidence or disagreement."
        actions={<Link className={secondary} href="/voices#service">See the steps</Link>} />
      {params.error && <p role="alert" className="dd-chip-warning rounded-xl p-4 text-sm">{params.error === "sample" ? "Describe your example in 20 to 500 characters." : "We couldn’t apply that change. Check the latest status before trying again."}</p>}
      {actor?.canReview && params.review === "updated" && <p role="status" className="dd-chip-accent rounded-xl p-4 text-sm">Review updated.</p>}
      <section className="dd-panel space-y-4 p-4 sm:p-6">
        <h2 className="text-xl font-bold">Your access</h2>
        {!actor ? (
          <Link className={button} href="/auth?next=%2Fvoices%2Freview">Sign in to check eligibility</Link>
        ) : <>
          <ul className="space-y-2 text-sm">
            <li>Email verification · {actor.emailVerified ? "Complete" : "Required"}</li>
            <li>Voter verification · {actor.voterVerified ? "Current" : "Independent verification required"}</li>
            <li>Trusted voice · {actor.trusted ? "Active" : actor.pending ? "Awaiting review" : actor.latest === "declined" ? "Declined" : actor.latest === "revoked" ? "Revoked" : "Inactive"}</li>
          </ul>
          {!actor.emailVerified && <Link className={secondary} href="/profile">Check account</Link>}
          {!actor.voterVerified && <Link className={secondary} href="/account/verification">Check voter verification</Link>}
          {actor.trusted && <div className="flex flex-wrap gap-2">
            <Link className={button} href="/debates">Start a video debate</Link>
            <Link className={secondary} href="/run-for-office/races">Explore races</Link>
          </div>}
          {actor.pending && <p className="text-sm text-[var(--dd-muted)]">Your example is in the private review queue. Return here to see the decision.</p>}
          {actor.canRequest && <form className="space-y-3" action={requestVoiceReview}>
            <label className="block font-semibold" htmlFor="sample">One example of your civic work</label>
            <p id="sample-help" className="text-sm leading-6 text-[var(--dd-muted)]">
              Include a discussion or group name, date and the evidence you shared. Only reviewers see this example. Leave out personal contact and voter details.
            </p>
            <textarea className="dd-input w-full px-3 py-3" rows={4} defaultValue={example} required id="sample" name="sample" aria-describedby="sample-help" minLength={20} maxLength={500} />
            <FormSubmitButton idleLabel="Request review" pendingLabel="Saving…" className={button} />
          </form>}
        </>}
      </section>
      {actor?.canReview && <ReviewQueue reviewer={actor.accountId} />}
    </div>
  );
}
