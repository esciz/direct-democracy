import { PageIntro } from "@/components/ui/page-intro";
import { ResetPasswordForm } from "@/components/domain/reset-password-form";

export const metadata = { title: "Reset password | Direct Democracy", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? "";
  return (
    <div className="mx-auto max-w-lg space-y-5 pb-10">
      <PageIntro
        eyebrow="Account security"
        title="Reset your password"
        description="Choose a new password. Resetting your password signs out your existing sessions."
      />
      <section className="dd-panel p-4 sm:p-6">
        <ResetPasswordForm token={/^[A-Za-z0-9_-]{43}$/.test(token) ? token : ""} />
      </section>
    </div>
  );
}
