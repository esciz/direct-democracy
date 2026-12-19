import { ArrowLeft, ArrowUpRight, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { requestGuidedVoterPortalVerificationAction, requestResidencyVerificationAction } from "@/app/account/verification/actions";
import { PageIntro } from "@/components/ui/page-intro";
import { AccountParticipationStatusCard } from "@/components/domain/account-participation-status-card";
import { requestCurrentEmailVerificationAction } from "@/lib/auth/actions";
import { getAccountParticipationStatus } from "@/lib/civic-signals/account-participation-status";
import { getDurableIdentityAccountById } from "@/lib/identity/durable-accounts";
import { prisma } from "@/lib/prisma";
import { listDurableVerificationClaimsForAccount } from "@/lib/identity/durable-verification";
import { readIdentityStore } from "@/lib/identity/storage";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

type AccountVerificationPageProps = {
  searchParams?: Promise<{ status?: string }>;
};

type VoterFileProviderAudit = {
  totals?: {
    providers?: number;
    recordsIndexed?: number;
    activeRecords?: number;
    countiesIndexed?: number;
  };
  providers?: Array<{
    county: string;
    dateOfRecord: string;
    activeRecords: number;
  }>;
};

function readVoterFileProviderAudit(): VoterFileProviderAudit | null {
  const filePath = path.join(process.cwd(), "data", "generated", "voter-file-provider-audit.json");
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, "utf8")) as VoterFileProviderAudit;
}

function statusClass(status: string) {
  switch (status) {
    case "verified":
    case "matched":
      return "border-transparent bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]";
    case "pending":
    case "pending_manual_review":
      return "border-transparent bg-[var(--dd-amber-soft)] text-[var(--dd-amber)]";
    case "rejected":
    case "revoked":
      return "border-transparent bg-[var(--dd-danger-soft)] text-[var(--dd-danger)]";
    default:
      return "border-[var(--dd-border)] bg-[var(--dd-panel-muted)] text-[var(--dd-muted)]";
  }
}

function claimStatusCopy(claim: { claimType: string; status: string; rejectionReason: string | null }) {
  if (claim.status === "matched" || claim.status === "verified") {
    return claim.claimType === "voter"
      ? "Verified voter status is active. Your source-backed votes can count as verified voter signals when privacy thresholds are met."
      : "Verified residency status is active for stakeholder analytics when privacy thresholds are met.";
  }
  if (claim.status === "pending" || claim.status === "pending_manual_review") {
    return "This request is waiting for authorized review. It is not published automatically.";
  }
  if (claim.status === "needs_information") {
    return claim.rejectionReason || "A reviewer needs more information before this request can continue.";
  }
  if (claim.status === "rejected") {
    return claim.rejectionReason || "This request was not approved. You can submit a corrected request if the information has changed.";
  }
  return "This claim is recorded privately for account verification history.";
}

function claimDate(value: string | null | undefined) {
  if (!value) return null;
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function AccountVerificationPage({ searchParams }: AccountVerificationPageProps) {
  const [params, user] = await Promise.all([searchParams, getCurrentSessionUser()]);
  if (!user) redirect("/auth");

  const [store, durableClaims] = await Promise.all([
    Promise.resolve(readIdentityStore()),
    listDurableVerificationClaimsForAccount(user.id).catch(() => []),
  ]);
  const localClaims = store.verificationClaims.filter((claim) => claim.userId === user.id);
  const durableClaimIds = new Set(durableClaims.map((claim) => claim.id));
  const claims = [...durableClaims, ...localClaims.filter((claim) => !durableClaimIds.has(claim.id))];
  const residencyClaims = claims.filter((claim) => claim.claimType === "residency");
  const voterClaims = claims.filter((claim) => claim.claimType === "voter");
  const hasPendingResidency = residencyClaims.some((claim) => claim.status === "pending" || claim.status === "pending_manual_review");
  const hasVerifiedResidency = residencyClaims.some((claim) => claim.status === "verified" && (!claim.expiresAt || new Date(claim.expiresAt).getTime() > Date.now()));
  const hasPendingVoter = voterClaims.some((claim) => claim.status === "pending" || claim.status === "pending_manual_review");
  const hasVerifiedVoter = voterClaims.some((claim) => claim.status === "matched" && (!claim.expiresAt || new Date(claim.expiresAt).getTime() > Date.now()));
  const participationStatus = await getAccountParticipationStatus(user, { signedIn: true });
  const voterFileProvider = readVoterFileProviderAudit();
  const identityAccount = await getDurableIdentityAccountById(user.id).catch(() => null);
  const emailVerified = identityAccount?.emailVerificationStatus === "verified";
  const lastEmailToken = identityAccount ? await prisma.identityToken.findFirst({ where: { accountId: identityAccount.id, purpose: "account_email_verification" }, orderBy: { createdAt: "desc" }, select: { metadata: true } }).catch(() => null) : null;
  const emailMetadata = lastEmailToken?.metadata;
  const emailRequest = emailMetadata && typeof emailMetadata === "object" && !Array.isArray(emailMetadata) && typeof emailMetadata.deliveryStatus === "string" ? { deliveryStatus: emailMetadata.deliveryStatus } : null;
  const activeStep = hasVerifiedVoter || hasPendingVoter ? "residency" : "voter";

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      <PageIntro
        eyebrow="Account verification"
        title="Verify your Nevada voter or residency status"
        description="Your application is private. Direct Democracy checks your details before approval and never publishes your submission automatically."
        actions={
          <Link href="/profile" className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2 text-sm">
            <ArrowLeft size={16} aria-hidden /> Back to profile
          </Link>
        }
        meta={
          <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-[var(--dd-blue)]" aria-label="Verification sections">
            <a href="#email-verification" className="py-2 hover:underline">Email</a>
            <a href="#voter-review" className="py-2 hover:underline">Voter lookup</a>
            <a href="#residency-review" className="py-2 hover:underline">Residency</a>
            <a href="#claim-history" className="py-2 hover:underline">Claim history</a>
          </nav>
        }
      />
      <div className="flex items-start gap-3 rounded-2xl bg-[var(--dd-blue-soft)] p-4 text-sm leading-6">
        <LockKeyhole className="mt-0.5 shrink-0 text-[var(--dd-blue)]" size={18} aria-hidden />
        <p><strong>Verification is currently Nevada-only.</strong> Submit details from official Nevada records only if you live in the state. If you live elsewhere, you can browse and test your account without submitting voter or residency information.</p>
      </div>

      {params?.status === "submitted" || params?.status === "residency-submitted" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
          Your residency review request was submitted successfully. It now appears in your private claim history and in the admin review queue.
        </section>
      ) : null}
      {params?.status === "voter-submitted" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
          Your guided voter portal verification was submitted successfully. Direct Democracy prepared a structured review packet from your official-source fields so an authorized reviewer can focus on exceptions instead of retyping the whole lookup.
        </section>
      ) : null}
      {params?.status === "voter-auto-matched" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
          Your voter registration matched an imported official voter-file record. Your account now has a verified voter claim.
        </section>
      ) : null}
      {params?.status === "email-sent" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
          Email verification link sent. Check your inbox and use the link within 24 hours.
        </section>
      ) : null}
      {params?.status === "email-verified" || params?.status === "email-already-verified" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
          Your email address is verified.
        </section>
      ) : null}
      {params?.status === "email-rate-limited" ? <p role="status" className="rounded-2xl bg-[var(--dd-amber-soft)] p-5 text-sm text-[var(--dd-amber)]">A verification link was requested recently. Wait a minute before requesting another. Up to three requests are allowed per half hour.</p> : null}
      {params?.status === "email-send-failed" || params?.status === "email-error" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          We could not send the email verification link. Please try again later.
        </section>
      ) : null}
      {params?.status === "email-invalid" || params?.status === "email-expired" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          That email verification link is invalid or expired. Request a fresh link below.
        </section>
      ) : null}
      {params?.status === "missing" || params?.status === "residency-missing" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          Add a residency area and accept the attestation before submitting the residency review.
        </section>
      ) : null}
      {params?.status === "voter-missing" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
          Add the county/jurisdiction, describe the official portal result, and accept the attestation before submitting.
        </section>
      ) : null}
      {params?.status === "voter-storage-error" ? (
        <section role="status" className="rounded-xl bg-[var(--dd-danger-soft)] p-4 text-sm leading-6 text-[var(--dd-danger)]">
          We could not save that guided voter review safely. Please try again in a moment. If it repeats, use the official lookup and contact an admin so the claim can be entered manually.
        </section>
      ) : null}

      <AccountParticipationStatusCard status={participationStatus} />

      <section id="email-verification" className="dd-panel scroll-mt-28 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="dd-kicker">Account security</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight">Email verification</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--dd-muted)]">
              Email verification keeps account recovery, review updates, and admin notices attached to the right person. It is separate from voter verification and does not change vote weight.
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
              <span className={`rounded-full border px-3 py-1 ${emailVerified ? "border-transparent bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]" : "border-transparent bg-[var(--dd-amber-soft)] text-[var(--dd-amber)]"}`}>
                {emailVerified ? "Email verified" : "Email unverified"}
              </span>
              {emailRequest ? (
                <span className="dd-chip rounded-full px-3 py-1">
                  Last request · {emailRequest.deliveryStatus.replaceAll("_", " ")}
                </span>
              ) : null}
            </div>
          </div>
          {!emailVerified ? (
            <form action={requestCurrentEmailVerificationAction}>
              <button type="submit" className="dd-button-primary inline-flex items-center gap-2 px-4 py-2 text-sm">
                Send verification link
              </button>
            </form>
          ) : null}
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">Verification steps</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {[
            {
              id: "voter",
              label: "1. Voter lookup",
              description: "Preferred Nevada path. Use imported voter files when available, then guided SOS lookup review.",
              state: hasVerifiedVoter ? "complete" : hasPendingVoter ? "pending" : activeStep === "voter" ? "active" : "locked",
            },
            {
              id: "residency",
              label: "2. Residency review",
              description: "Backup/manual residency review after voter lookup is matched or pending.",
              state: hasVerifiedResidency ? "complete" : hasPendingResidency ? "pending" : activeStep === "residency" ? "active" : "locked",
            },
            {
              id: "history",
              label: "3. Claim history",
              description: "Review private claim status and any reviewer decisions.",
              state: claims.length ? "active" : "locked",
            },
          ].map((step) => (
            <div
              key={step.id}
              className={`rounded-2xl border p-4 ${
                step.state === "complete"
                  ? "border-transparent bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]"
                  : step.state === "pending"
                    ? "border-transparent bg-[var(--dd-amber-soft)] text-[var(--dd-amber)]"
                    : step.state === "active"
                      ? "border-[var(--dd-control-border)] bg-[var(--dd-panel)] text-[var(--dd-text)]"
                      : "border-[var(--dd-border)] bg-[var(--dd-panel-muted)] text-[var(--dd-muted)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{step.label}</p>
                <span className="rounded-full bg-[var(--dd-panel)] px-2.5 py-1 text-xs font-semibold capitalize">{step.state}</span>
              </div>
              <p className="mt-2 text-xs leading-5">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-5">
        <div id="voter-review" className="dd-panel scroll-mt-28 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="dd-kicker">Guided voter verification</p>
              <h2 className="mt-1 text-xl font-bold tracking-tight">Use the official Nevada voter lookup</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--dd-muted)]">
                Direct Democracy first checks imported official voter-file records. If your county is not indexed yet, use the official Nevada voter search as the source step and submit a review-ready claim using the County Voter ID and Election Precinct shown by the lookup.
              </p>
              <p className="mt-4 max-w-3xl rounded-2xl bg-[var(--dd-teal-soft)] p-4 text-sm leading-6 text-[var(--dd-teal)]">
                This voter workflow is for Nevada residents only. If you live outside Nevada, do not submit voter ID or residency fields here. The feature will expand only after new state sources are added.
              </p>
            </div>
            <a
              href="https://www.nvsos.gov/votersearch/"
              target="_blank"
              rel="noreferrer"
              className="dd-button-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              Open official lookup <ArrowUpRight size={15} aria-hidden />
            </a>
          </div>

          {hasVerifiedVoter ? (
            <div className="mt-5 rounded-xl bg-[var(--dd-teal-soft)] p-5 text-sm leading-6 text-[var(--dd-teal)]">
              You already have an active verified voter claim. Your source-backed votes can count as verified voter signals when privacy thresholds are met.
            </div>
          ) : hasPendingVoter ? (
            <div className="mt-5 rounded-xl bg-[var(--dd-amber-soft)] p-5 text-sm leading-6 text-[var(--dd-amber)]">
              A guided voter portal request is pending review. Once approved, your account becomes verified voter eligible without changing vote weight.
            </div>
          ) : (
            <form action={requestGuidedVoterPortalVerificationAction} className="mt-5 grid items-start gap-4 lg:grid-cols-2">
              <div className="dd-panel-muted p-4 text-sm leading-6 lg:col-span-2">
                {voterFileProvider?.totals?.activeRecords ? (
                  <>
                    Automated matching is currently available for {voterFileProvider.providers?.map((provider) => provider.county).join(", ") || "indexed counties"} using {voterFileProvider.totals.activeRecords.toLocaleString()} active official records. For other Nevada counties, a reviewer must confirm the lookup before approval.
                  </>
                ) : (
                  <>Automated voter-file matching is not indexed yet. This form will submit an assisted official-portal review request.</>
                )}
              </div>
              <label className="block text-sm font-semibold">
                Registered first name
                <input
                  name="registeredFirstName"
                  required
                  placeholder="First name as registered"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                Registered last name
                <input
                  name="registeredLastName"
                  required
                  placeholder="Last name as registered"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                County or jurisdiction shown by the lookup
                <input
                  name="countyOrJurisdiction"
                  required
                  placeholder="Carson City or Washoe County"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                County Voter ID
                <input
                  name="countyVoterId"
                  required
                  inputMode="numeric"
                  placeholder="ID from the official lookup"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                Election Precinct
                <input
                  name="electionPrecinct"
                  required
                  placeholder="Precinct from the official lookup"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                Voting status shown by official lookup
                <select
                  name="portalResultSummary"
                  required
                  defaultValue=""
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                >
                  <option value="" disabled>Select the status you saw</option>
                  <option value="Official Nevada voter lookup shows voting status active.">Active</option>
                  <option value="Official Nevada voter lookup shows voting status inactive.">Inactive</option>
                  <option value="Official Nevada voter lookup shows voting status canceled or cancelled.">Canceled</option>
                  <option value="Official Nevada voter lookup shows a registered voter record, but the status needs reviewer confirmation.">Status shown, needs reviewer confirmation</option>
                  <option value="Official Nevada voter lookup did not show a clear voter-registration status.">No clear status shown</option>
                </select>
                <p className="mt-2 text-xs font-normal leading-5 text-[var(--dd-muted)]">
                  Choose the status exactly as the official lookup presents it. If unsure, choose "needs reviewer confirmation."
                </p>
              </label>
              <label className="flex gap-3 dd-panel-muted p-4 text-sm leading-6 lg:col-span-2">
                <input name="attestationAccepted" type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--dd-action)]" required />
                <span>I used the official Nevada voter lookup and attest that the submitted summary reflects my own voter-registration result. I understand this enters review and is not published automatically.</span>
              </label>
              <button type="submit" className="w-fit dd-button-primary px-5 py-2.5 text-sm">
                Submit guided voter review
              </button>
            </form>
          )}
        </div>

        {hasVerifiedVoter || hasPendingVoter ? (
        <div id="residency-review" className="dd-panel scroll-mt-28 p-4 sm:p-6">
          <p className="dd-kicker">Residency request</p>
          <h2 className="mt-1 text-xl font-bold tracking-tight">Request manual review</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--dd-muted)]">
            Submit a Nevada residency review request for this account. This does not verify voter registration, does not publish your information, and does not change vote weight.
          </p>

          {hasVerifiedResidency ? (
            <div className="mt-5 rounded-xl bg-[var(--dd-teal-soft)] p-5 text-sm leading-6 text-[var(--dd-teal)]">
              You already have an active verified residency claim. Voter-provider matching can be added later without changing your vote weight.
            </div>
          ) : hasPendingResidency ? (
            <div className="mt-5 rounded-xl bg-[var(--dd-amber-soft)] p-5 text-sm leading-6 text-[var(--dd-amber)]">
              A residency request is already pending manual review. You can submit a new request only after the current one is reviewed or expires.
            </div>
          ) : (
            <form action={requestResidencyVerificationAction} className="mt-5 space-y-4">
              <label className="block text-sm font-semibold">
                Nevada residency area
                <input
                  name="residencyArea"
                  required
                  placeholder="Carson City, Washoe County, Henderson"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                Community ID or slug, optional
                <input
                  name="communityId"
                  placeholder="carson-city"
                  className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">
                Evidence note, optional
                <textarea
                  name="evidenceDescription"
                  rows={4}
                  placeholder="Describe the evidence an admin should review. Do not paste full SSNs, passwords, or private account numbers."
                  className="dd-input mt-1.5 w-full px-3 py-2 text-base"
                />
              </label>
              <label className="flex gap-3 dd-panel-muted p-4 text-sm leading-6">
                <input name="attestationAccepted" type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--dd-action)]" required />
                <span>I attest that this request is for my current Nevada residency and understand it requires manual review before affecting verified stakeholder analytics.</span>
              </label>
              <button type="submit" className="dd-button-primary px-5 py-2.5 text-sm">
                Submit residency review
              </button>
            </form>
          )}
        </div>
        ) : (
          <div id="residency-review" className="dd-panel scroll-mt-28 p-4 sm:p-6">
            <h2 className="text-lg font-bold tracking-tight">Residency review</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">
              Manual review becomes available once your <a href="#voter-review" className="font-semibold text-[var(--dd-blue)] underline">voter lookup</a> is pending or verified.
            </p>
          </div>
        )}

        <div id="claim-history" className="dd-panel scroll-mt-28 p-4 sm:p-6">
          <p className="dd-kicker">Claim history</p>
          <h2 className="mt-1 text-xl font-bold tracking-tight">Private verification status</h2>
          <div className="mt-5 space-y-3">
            {[...residencyClaims, ...voterClaims].length ? (
              [...residencyClaims, ...voterClaims].map((claim) => (
                <div key={claim.id} className={`rounded-2xl border p-4 text-sm ${statusClass(claim.status)}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold capitalize">{claim.claimType} claim</p>
                    <span className="rounded-full bg-[var(--dd-panel)] px-2.5 py-1 text-xs font-semibold">{claim.status.replaceAll("_", " ")}</span>
                  </div>
                  <p className="mt-2 text-xs">Method · {claim.method.replaceAll("_", " ")}</p>
                  <p className="mt-1 text-xs">Evidence · {claim.evidenceDisposition.replaceAll("_", " ")}</p>
                  <p className="mt-2 text-xs leading-5">{claimStatusCopy(claim)}</p>
                  {claim.reviewContext ? (
                    <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                      <p className="rounded-xl bg-[var(--dd-panel)] p-3">County · {claim.reviewContext.countyOrJurisdiction ?? "not provided"}</p>
                      <p className="rounded-xl bg-[var(--dd-panel)] p-3">Precinct · {claim.reviewContext.electionPrecinct ?? "not provided"}</p>
                      <p className="rounded-xl bg-[var(--dd-panel)] p-3">Voter ID ending · {claim.reviewContext.countyVoterIdLast4 ?? "not provided"}</p>
                    </div>
                  ) : null}
                  {claim.verifiedAt ? <p className="mt-1 text-xs">Verified · {claimDate(claim.verifiedAt)}</p> : null}
                  {claim.expiresAt ? <p className="mt-1 text-xs">Expires · {new Date(claim.expiresAt).toLocaleDateString()}</p> : null}
                </div>
              ))
            ) : (
              <div className="dd-panel-muted p-4 text-sm leading-6">
                No residency or voter verification claims have been submitted for this account yet.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
