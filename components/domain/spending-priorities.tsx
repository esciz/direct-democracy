import { join } from "node:path";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import city from "@/data/seed/carson-grant-review.json";
import { money, readRuntime, records, sum, type Runtime } from "@/lib/financials/nevada-records";

type Props = { area: "carson" | "washoe"; runtime?: Runtime | null };
type Award = {
  purpose: string;
  recipient: string;
  cents: number;
  payment?: number;
  status: string;
  source: string;
};

const dollars = (cents: number) => money(cents).replace(/\.00$/, "");
const day = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const linkStyle = "font-semibold text-[color:var(--dd-blue)] hover:underline";

// FY 2027 award schedule, pp. 1–2. Group by purpose, not by vendor.
// The sheriff's interview program uses the provider named on p. 4 of the staff memo.
const schedule: [purpose: string, recipient: string, cents: number, page: number, vendor?: string][] = [
  ["Youth programs", "Boys & Girls Club of Western Nevada operations", 12_000_000, 2, "000267"],
  ["Youth programs", "Ron Wood Family Resource Center youth services", 5_412_000, 1, "001740"],
  ["Child advocacy", "Sheriff’s Office interviews through the Rural Child Advocacy Center", 4_500_000, 1, "007530"],
  ["Child advocacy", "CASA advocates for children in court", 4_000_000, 1],
  ["Senior meals and transportation", "Carson City Senior Center’s Meals on Wheels", 4_880_500, 1, "000356"],
  ["Senior meals and transportation", "Nevada Rural Counties RSVP rides for health care and food", 1_500_000, 1],
  ["Dental care", "Nevada Health Centers mobile dental care", 4_500_000, 2],
  ["Dental care", "FISH emergency dental care", 750_000, 2],
  ["Mental health and substance use care", "Carson City Community Counseling Center", 2_300_000, 2, "000477"],
  ["Emergency shelter and assault response", "Advocates to End Domestic Violence", 1_500_000, 1],
];

function carsonAwards(): Award[] {
  // Keep a later review from silently inheriting program labels or linking a new check by name.
  if (city.documents.schedule.sha256 !== "3474330f31f56565bec619498a88269cb803f431ba536e4bbd6b14d2e6b01623") return [];
  const awards = schedule.map(([purpose, recipient, cents, page, vendor]) => {
    const checks = city.checks.filter(c => c.vendor === vendor && c.annualCents === cents);
    return {
      purpose, recipient, cents, source: city.documents.schedule.url + "#page=" + page,
      payment: checks.length ? sum(checks.flatMap(c => c.invoices)) : undefined,
      status: checks.map(c => "Check " + c.check + (c.cleared ? " cleared " + day(c.cleared) : " · Clearance unconfirmed")).join(" · "),
    };
  });
  return sum(awards) === city.competitiveCents + city.qualityOfLifeCents &&
    sum(awards.map(a => ({ cents: a.payment ?? 0 }))) === sum(city.checks.flatMap(c => c.invoices)) ? awards : [];
}

// Plain-language purposes in the county's Dec 8 and Dec 15 meeting summaries.
// Use the district allocations once. The board's grouped votes cover the same money.
const countyPurposes: Record<string, string> = {
  "Truckee Meadows Fire Protection District · Gerlach": "Fire equipment and supplies for Gerlach",
  "Washoe County Commissioner Support · Gerlach printer": "Printer for Gerlach Community Center",
  "Empowerment Center": "Job and life skills training for women",
  "Lifestyle Homes Foundation": "Food and clothing for seniors in Cold Springs",
  "Reno Toy Run": "Christmas toys for children",
  "Sun Valley General Improvement District · movie screen": "Outdoor movie screen rental in Sun Valley",
  "Washoe County Regional Parks and Open Space · 288 wristbands for Dragon Lights": "288 Dragon Lights passes for foster families",
};

function countyAwards(ledger: Runtime["washoe"]["data"]): Award[] {
  return records.followups.map((grant, i) => {
    // Resolve the original index before sorting. No award identifiers appear in this ledger.
    const match = ledger?.grantLinks[i];
    const key = grant.day.startsWith("2026-12-") ? countyPurposes[grant.title] : undefined;
    return {
      purpose: key ?? grant.title, recipient: grant.title.split(" · ")[0] + " · District " + grant.district,
      cents: grant.approved, source: grant.source,
      payment: match ? grant.approved : undefined,
      status: match ? "Document " + match.doc + " cleared " + day(match.cleared) : "",
    };
  });
}

function byPurpose(awards: Award[]) {
  const groups = new Map<string, Award[]>();
  for (const award of awards) {
    const group = groups.get(award.purpose) ?? [];
    group.push(award);
    groups.set(award.purpose, group);
  }
  return Array.from(groups, ([purpose, items]) => ({ purpose, items, cents: sum(items) }))
    .sort((a, b) => b.cents - a.cents);
}

export function SpendingPriorities({ area, runtime }: Props) {
  const isCity = area === "carson";
  const current = runtime === undefined ? readRuntime() ?? readRuntime(join(process.cwd(), "data/seed/nevada-checkbook-review.json")) : runtime;
  const ledger = current?.washoe.data;
  const awards = isCity ? carsonAwards() : countyAwards(ledger ?? null);
  const groups = byPurpose(awards);
  const total = sum(awards);
  if (!total) return null;

  const first = groups[0];
  const share = Math.round(first.cents * 100 / total);
  const focus = first.purpose[0].toLowerCase() + first.purpose.slice(1);
  const matches = awards.filter(a => a.payment !== undefined);
  const matched = matches.reduce((n, award) => n + (award.payment ?? 0), 0);
  const cleared = sum(city.checks.filter(c => c.cleared).flatMap(c => c.invoices));
  const paidLabel = isCity ? "Marked paid" : "Possible match";
  const href = isCity ? "/records?section=payments&q=Community+grants" : "/records?section=grants";

  return (
    <section id="spending-priorities" className="dd-panel min-w-0 space-y-3 rounded-3xl p-4 text-sm leading-6 sm:p-6">
      <div>
        <p className="dd-kicker">
          {isCity ? "Carson City · FY 2027" : "Washoe County · December 2026"}
        </p>
        <h3 className="mt-1 text-xl font-bold tracking-tight">
          {isCity ? "What do community grants support?" : "What did the county approve for district grants?"}
        </h3>
      </div>
      <p className="text-[color:var(--dd-text)]">
        {isCity ? <>The city set aside {share}% of its {dollars(total)} annual grant limit</>
          : <>Of the {dollars(total)} approved across {awards.length} district grants, {share}% was</>} for <strong>{focus}</strong>.
        {" "}{isCity ? <>The city marked <strong>{dollars(matched)}</strong> paid through {day(city.ledgerThrough)}.
          Check registers confirm {dollars(cleared)} cleared.</> : <>
          {ledger && matches.length > 0
            ? <>The county ledger through {day(ledger.latest)} shows {matches.length} possible {matches.length === 1 ? "match" : "matches"} totaling <strong>{dollars(matched)}</strong>.</>
            : <>{ledger ? "We found no matches through " + day(ledger.latest) + "." : "Payment matches are unavailable."}</>}
          {" "}The ledger lacks grant IDs, so payments remain unconfirmed.
        </>}
      </p>
      {isCity && current?.carson.data && current.carson.data.latest > city.ledgerThrough &&
        <p className="text-[color:var(--dd-amber)]">Newer city payments still need review.</p>}
      {!isCity && current?.washoe.status === "held" && ledger &&
        <p className="text-[color:var(--dd-amber)]">The latest ledger check failed. These matches use the last saved copy.</p>}

      <p className="text-base font-bold">Approved by purpose</p>
      <div className="grid items-start gap-x-6 md:grid-cols-2">
        {groups.map(group => (
          <details className="group min-w-0 border-t border-[color:var(--dd-border)]" key={group.purpose}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 font-semibold group-hover:text-[color:var(--dd-blue)]">{group.purpose}</span>
              <span className="flex shrink-0 items-center gap-2 font-bold tabular-nums text-[color:var(--dd-teal)]">
                {dollars(group.cents)}
                <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
              </span>
            </summary>
            <ul className="space-y-3 pb-3 text-[color:var(--dd-muted)]">
              {group.items.map(item => (
                <li key={item.recipient} className="border-l-2 border-[color:var(--dd-teal)] pl-3">
                  <a className={linkStyle} href={item.source} target="_blank" rel="noreferrer">{item.recipient} ↗</a>
                  <p className="tabular-nums">
                    Approved {dollars(item.cents)} · {item.payment === undefined ? "Payment unconfirmed" : paidLabel + " " + dollars(item.payment)}
                  </p>
                  {item.status && <p>{item.status}</p>}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-[color:var(--dd-border)] pt-2">
        <p className="text-xs leading-5 text-[color:var(--dd-muted)]">Select a purpose to see recipients and payment records.</p>
        <Link href={href} className={linkStyle} prefetch={false}>{isCity ? "Trace the checks" : "Check the grant records"} →</Link>
      </div>
    </section>
  );
}
