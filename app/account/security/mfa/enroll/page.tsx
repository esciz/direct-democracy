import { PageIntro } from "@/components/ui/page-intro";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MfaEnrollmentForm } from "@/components/domain/mfa-enrollment-form";
import { getDurableIdentityAccountById } from "@/lib/identity/durable-accounts";
import { startDurableMfaEnrollment } from "@/lib/identity/durable-security";
import { buildOtpAuthUri, createPseudoQrSvgDataUri, decryptMfaSecret, getMfaConfigurationStatus } from "@/lib/identity/mfa";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export default async function MfaEnrollPage() {
  const user = await getCurrentSessionUser();
  if (!user) redirect("/auth");
  const account = await getDurableIdentityAccountById(user.id);
  if (!account) redirect("/auth");
  const status = getMfaConfigurationStatus();
  const isConfigured = status === "configured";
  let manualKey: string | null = null;
  let qrDataUri: string | null = null;
  let otpauthUri: string | null = null;

  if (isConfigured && account.mfaEnabled && !account.mfaEnrollmentRequired) {
    redirect("/account/security/mfa/challenge");
  }

  if (isConfigured) {
    const enrollment = await startDurableMfaEnrollment(user.id);
    if (enrollment.ok) {
      manualKey = decryptMfaSecret(enrollment.encryptedSecret);
      otpauthUri = buildOtpAuthUri({ email: account.email, secret: manualKey });
      qrDataUri = createPseudoQrSvgDataUri(otpauthUri);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <PageIntro
        eyebrow="Account security"
        title="Admin MFA enrollment"
        description="Admin accounts must enroll a time-based authenticator before full admin access. Your setup secret is encrypted, and recovery codes are stored as hashes."
      />
      <section className="dd-panel p-4 sm:p-6">

        {!isConfigured ? (
          <div role="status" className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-sm leading-6 text-[var(--dd-amber)]">
            <p className="font-semibold">MFA encryption is not configured.</p>
            {process.env.NODE_ENV === "production" ? (
              <p className="mt-2">Ask an operator to configure the MFA encryption key before enrolling admin accounts.</p>
            ) : (
              <p className="mt-2">
                Run <code className="break-all rounded bg-[var(--dd-panel)] px-2 py-1">npm run mfa:configure-local</code>, then restart the dev server and return here.
              </p>
            )}
          </div>
        ) : manualKey && qrDataUri && otpauthUri ? (
          <>
            <div className="mb-5 grid items-start gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <div className="mx-auto w-full max-w-44 rounded-2xl border border-[var(--dd-border)] bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUri} alt="Authenticator setup visual" className="h-full w-full" />
              </div>
              <div className="dd-panel-muted p-4">
                <p className="text-sm font-semibold">Manual setup key</p>
                <code className="mt-2 block select-all break-all rounded-lg border border-[var(--dd-border)] bg-[var(--dd-panel)] p-3 text-sm">{manualKey}</code>
                <p className="mt-3 text-sm leading-6 text-[var(--dd-muted)]">
                  Use the setup link or copy the manual key into an authenticator app, then enter the current six-digit code. The enrollment secret is encrypted at rest and reused only for the active enrollment window.
                </p>
                <a href={otpauthUri} className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-[var(--dd-blue)] hover:underline">
                  Open authenticator setup link
                </a>
              </div>
            </div>
            <MfaEnrollmentForm />
          </>
        ) : (
          <div role="alert" className="rounded-xl bg-[var(--dd-danger-soft)] p-4 text-sm text-[var(--dd-danger)]">
            MFA enrollment could not be started. Refresh this page or reset MFA from a trusted terminal.
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-3 border-t border-[var(--dd-border)] pt-4">
          <Link href="/account/security/change-password" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
            Change password
          </Link>
          <Link href="/profile" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
            Back to profile
          </Link>
        </div>
      </section>
    </div>
  );
}
