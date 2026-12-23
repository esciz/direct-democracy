import Link from "next/link";
import { cookies } from "next/headers";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { consentTag } from "@/lib/audience/policy";
import { VisitSettings } from "@/components/audience/visit-choice";

export const metadata = { title: "Visit privacy | Direct Your Democracy" };

export default async function VisitPrivacy() {
  return <article className="mx-auto max-w-2xl space-y-6 py-8 pb-32 text-base leading-7">
    <Link className="text-sm font-semibold text-[var(--dd-blue)]" href="/">Direct Your Democracy</Link>
    <h1 className="text-3xl font-bold tracking-tight">Visit privacy</h1>
    <p>Help us see whether people return and open original records. Taking part is optional.
      You can use the site either way. Your choice has no effect on civic participation.</p>
    <section className="dd-panel p-5"><VisitSettings tag={consentTag((await cookies()).get(MOCK_AUTH_COOKIE)?.value)} /></section>
    <h2 className="text-xl font-bold">What counts</h2>
    <p>After you opt in, interacting with selected public civic pages can count once per Pacific day.
      We also count whether you clicked a marked meeting source link that day.
      Two active dates in the same reporting period count as a return.</p>
    <p>For signed-out visits we use a random browser code. For eligible signed-in accounts with
      verified email we instead use an account-based code so switching devices doesn't double count an account.
      We keep those groups separate. An account or browser cannot prove someone is a unique voter or resident.</p>
    <h2 className="text-xl font-bold">What stays private</h2>
    <p>Visit analytics stores coded identifiers, days and a source-click flag. It does not save names,
      emails, IP addresses, page or link addresses, searches, voting choices or political interests.
      The admin report shows totals. We may share aggregate figures with funders.</p>
    <p>Permission lasts up to 30 days on this browser. Signed-in permission ends with that sign-in.
      We ask again when you switch between signed-in and signed-out use.
      Signed-out visitors sharing a browser also share a choice and a browser code. Turning it off stops future counts here and removes
      your browser code. Earlier activity ages out of reports after 30 days. The private store removes
      expired days on the next new activity. We respect Global Privacy Control and Do Not Track.
      Clearing local storage resets your choice.</p>
    <p className="text-sm text-[var(--dd-muted)]">These controls cover optional visit analytics.
      Account features, security checks and operational hosting logs work separately.</p>
  </article>;
}
