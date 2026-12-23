import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageIntro } from "@/components/ui/page-intro";
import { ADMIN_PREVIEW_COOKIE } from "@/lib/admin-preview/context";
import { requireAdminPage } from "@/lib/admin/permissions";
import { readAudience } from "@/lib/audience/store";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { durableAdminSecurityGate } from "@/lib/identity/session-tokens";

export const dynamic = "force-dynamic";

type Report = Awaited<ReturnType<typeof readAudience>>;
type Group = "members" | "guests";

const count = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
// The store supplies Pacific calendar dates. Format those labels without converting time zones.
const date = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

async function requireAudienceAdmin() {
  const admin = await requireAdminPage("dataops.view");
  const jar = await cookies();
  // The general operations console also accepts demo admins. Audience data never does.
  if (process.env.VERCEL_ENV === "preview" || jar.has(ADMIN_PREVIEW_COOKIE)) notFound();
  const session = await resolveDurableSession(jar.get(MOCK_AUTH_COOKIE)?.value);
  if (!session || session.suspicious || session.accountId !== admin.id ||
      !["admin", "platform_admin"].includes(session.account.role) ||
      session.account.emailVerificationStatus !== "verified" || durableAdminSecurityGate(session) !== "ok") {
    notFound();
  }
}

function GroupMetrics({ group, report }: { group: Group; report: Report }) {
  const members = group === "members";
  const label = members ? "Verified email accounts" : "Signed-out browsers";
  const periods = report.periods.map(period => ({
    ...period[group], days: period.days, from: period.from,
    canReturn: period.days > 1 && Boolean(report.started && report.started < report.through),
  }));
  const metrics = [
    ["Active", periods.map(p => count.format(p.active))],
    ["Returned", periods.map(p => p.canReturn ? count.format(p.returning) : "—")],
    ["Return rate", periods.map(p => p.canReturn && p.active ? percent.format(p.returning / p.active) : "—")],
    ["Clicked a source", periods.map(p => count.format(p.sourceOpeners))],
    ["Active days", periods.map(p => count.format(p.activeDays))],
  ] as const;
  return (
    <section className="dd-panel p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
        <span aria-hidden className={members ? "size-3 rounded-full bg-[var(--dd-blue)]" : "size-3 rounded-full bg-[var(--dd-teal)]"} />
        {label}
      </h2>
      <p className="mt-1 text-sm text-slate-500">{members ? "One count per active account in each period." : "One count per active browser in each period."}</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-right text-xs tabular-nums sm:text-sm">
          <caption className="sr-only">{label} through {date(report.through)}</caption>
          <thead className="text-slate-500"><tr>
            <th scope="col" className="py-2 text-left font-medium">Activity</th>
            {periods.map(p => <th key={p.days} scope="col" className="whitespace-nowrap pl-2 font-semibold">
              {p.days === 1 ? "Today" : p.days + " days"}
            </th>)}
          </tr></thead>
          <tbody>{metrics.map(([name, values]) => (
            <tr key={name} className="border-t border-[var(--dd-border)]">
              <th scope="row" className="py-3 text-left font-medium text-slate-600">{name}</th>
              {values.map((value, i) => <td className="whitespace-nowrap pl-2 font-semibold" key={i}>{value}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function Trend({ report }: { report: Report }) {
  const days = report.trend.filter(d => report.started && d.day >= report.started);
  if (days.length < 2) return null;
  const peak = Math.max(1, ...days.flatMap(d => [d.members, d.guests]));
  const groups = ["members", "guests"] as const;
  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold tracking-tight">Daily activity</h2>
        <p className="text-sm text-slate-500">{date(days[0].day)} – {date(report.through)}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium">
        <span><span aria-hidden className="mr-2 inline-block size-2.5 rounded-full bg-[var(--dd-blue)]" />Accounts</span>
        <span><span aria-hidden className="mr-2 inline-block size-2.5 rounded-full bg-[var(--dd-teal)]" />Browsers</span>
      </div>
      <div className="mt-4 flex justify-between gap-1 border-b border-[var(--dd-control-border)]" aria-hidden>
        {days.map(d => (
          <div key={d.day} className="flex h-32 min-w-0 flex-1 items-end justify-center gap-px sm:gap-1"
            title={date(d.day) + " · " + d.members + " accounts, " + d.guests + " browsers"}>
            {groups.map(group => (
              <div key={group} className="w-2/5 max-w-6 rounded-t-sm" style={{
                height: (d[group] / peak) * 100 + "%",
                minHeight: d[group] ? 2 : 0,
                backgroundColor: group === "members" ? "var(--dd-blue)" : "var(--dd-teal)",
              }} />
            ))}
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-2 flex justify-between gap-1 text-xs tabular-nums text-slate-500">
        {days.map((d, index) => <span className="min-w-0 flex-1 text-center" key={d.day}>
          {days.length > 10 && index % 2 === 1 ? "" : Number(d.day.slice(-2))}
        </span>)}
      </div>
      <details className="dd-civic-details">
        <summary>View daily counts</summary>
        <table className="mt-2 w-full text-right text-sm tabular-nums">
          <thead><tr><th scope="col" className="text-left">Pacific date</th><th scope="col">Accounts</th><th scope="col">Browsers</th></tr></thead>
          <tbody>{days.map(d => <tr key={d.day} className="border-t border-[var(--dd-border)]">
            <th className="py-2 text-left font-normal" scope="row">{date(d.day)}</th>
            <td>{count.format(d.members)}</td><td>{count.format(d.guests)}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

export default async function AudiencePage() {
  await requireAudienceAdmin();
  const report = await readAudience().catch(() => null);
  return (
    <div className="space-y-5 pb-10">
      <PageIntro eyebrow="Admin operations" title="Audience and return visits"
        description="Only opted-in interactions appear here. A person can use several browsers or sign in after browsing. Keep the two groups separate."
        actions={<Link href="/admin/operations" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">Back to operations</Link>}
      />
      {!report ? (
        <p role="status" className="dd-panel p-5">Audience data is unavailable. Try again later. Counts are hidden until the report loads.</p>
      ) : !report.started ? (
        <section className="dd-panel p-6">
          <h2 className="text-lg font-semibold">Waiting for the first opted-in visit</h2>
          <p className="mt-1 text-sm text-slate-500">Daily counts begin with the first qualifying interaction. Return visits need activity on at least two Pacific dates.</p>
        </section>
      ) : (
        <>
          <p className="text-sm text-slate-500">Tracking since {date(report.started)}. All periods include today, {date(report.through)}, in Pacific time. Today is still in progress.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <GroupMetrics group="members" report={report} />
            <GroupMetrics group="guests" report={report} />
          </div>
          <Trend report={report} />
          <section className="dd-panel-muted space-y-2 p-5 text-sm leading-6 text-slate-600">
            <h2 className="text-base font-bold text-[var(--dd-text)]">Reading these numbers</h2>
            <p><strong>Return rate</strong> is the share of active accounts or browsers seen on at least two dates in the same period. A dash means the period is too short or there is no denominator.</p>
            <p><strong>Clicked a source</strong> counts each account or browser that clicked a marked meeting link once per period. We cannot tell whether the document loaded. <strong>Active days</strong> adds up the distinct days each account or browser was active.</p>
            <p>Consent rates and browser settings affect coverage. These counts cannot establish how many residents or registered voters visited.</p>
          </section>
        </>
      )}
    </div>
  );
}
