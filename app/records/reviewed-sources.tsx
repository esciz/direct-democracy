import Link from "next/link";
import watch from "@/data/seed/carson-minutes-watch.json";
import roles from "@/data/seed/nevada-company-roles.json";
import review from "@/data/seed/nevada-filing-review.json";
import activity from "@/data/seed/nevada-activity-watch.json";
import references from "@/data/seed/nevada-meeting-references.json";
import plateau from "@/data/seed/carson-plateau-review.json";
import { money, type Runtime } from "@/lib/financials/nevada-records";
import { Source } from "./trails";

export const registry = new Map(roles.companies.flatMap(c => c.labels.map(label => [label, c] as const)));

export function registryDetails(name: string, receiptDate: string) {
  const company = registry.get(name);
  if (!company) return;
  const management = roles.management.find(m => m.id === company.next);
  const names = company.officers.map((person, i) =>
    company.officerDates ? person + " (" + company.officerDates[i] + ")" : person).join(", ");
  const role = company.role + (company.officers.length === 1 ? "" : "s");
  const title = company.name + " · " + company.id;
  const officers = role + " · " + names;
  const second = management && management.name + " · " + management.id + " · " + management.role + " · " + management.officer;
  const timing = company.updated > receiptDate || (management && management.updated > receiptDate);
  return {
    search: [title, officers, second].join(" "),
    content: <div className="space-y-1 border-l-2 border-[color:var(--dd-teal)] pl-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--dd-teal)]">Nevada name match · checked {roles.checked}</p>
      <p className="font-semibold">{title}</p>
      <p>{officers}</p>
      <p className="text-xs text-[color:var(--dd-muted)]">{company.officerDates ? "Registry update dates appear beside each name." : "Registry update · " + company.updated}</p>
      {management && <>
        <p className="pt-1">{second}</p>
        <p className="text-xs text-[color:var(--dd-muted)]">Registry update · {management.updated}</p>
      </>}
      {timing && <p className="text-[color:var(--dd-amber)]">At least one role was updated after this receipt. The listing cannot establish who held that role on the contribution date.</p>}
      <p className="text-[color:var(--dd-muted)]">The registration gives no ownership percentages. A matching name alone cannot identify the payer.</p>
    </div>,
  };
}

export const swdName = "SWD INVESTMENTS LLC";
export const swdFacts = "Wesley K. Duncan reported one $10,000 monetary contribution on April 15, 2026. Nevada lists the contributor in Louisville, Kentucky. The Nevada LLC with the same name remains an unverified match.";
export const wireFacts = "Both reports also list a $10,000 payment on April 16 to National Financial Services Wire under office expenses (code A). Neither entry identifies a refund or connects the payment to SWD.";

export function SwdSources() {
  return <div className="space-y-2">
    <p>The July 15 original names the Sparks city attorney office. The October 9 amendment names the Washoe County district attorney office. Both link to the same state contributor record, which lists one receipt. Only the amendment contributes to the total.</p>
    <p>{wireFacts}</p>
    <p>Two earlier receipts list SWD Partners in Reno. A separate 2025 receipt lists a trust. Neither record identifies the sender of the Louisville payment. We keep all four receipts separate.</p>
    <div className="flex flex-wrap gap-x-3">
      <Source url={review.swd.original} label="Original report" />
      <Source url={review.swd.index} label="Duncan filing history" />
      <Source url={review.swd.payee} label="Separate expense" />
    </div>
  </div>;
}

function ActivityWatch({ runtime }: { runtime: Runtime | null }) {
  const checks = activity.profiles.map(p => ({ ...p, status: runtime?.probes.sources?.["activity-" + p.id] }));
  const changed = checks.filter(p => p.status === "review");
  const checked = checks.filter(p => p.status === "unchanged").length;
  return <>
    {changed.length > 0 && <p className="text-[color:var(--dd-amber)]">Check the state records for {changed.map(p => p.candidate).join(", ")}. A comparison profile changed or could no longer be identified.</p>}
    <details>
      <summary className="cursor-pointer py-1 text-[color:var(--dd-blue)]">How we check for activity when a state link is unavailable</summary>
      <div className="space-y-2 py-1">
        <p>We compare counts and totals across all periods in Nevada Campaign Contributions with a copy from {activity.observedOn}. This covers the four gaps in the other directory and Duncan’s Sparks profile. A change can prompt a filing review. These profiles cannot verify a quarter, a new amendment or a report with no activity.</p>
        {checks.some(p => p.status) && <p>Last check on {runtime?.probes.attemptedAt?.slice(0, 10)} · {checked} unchanged · {changed.length} need review · {checks.length - checked - changed.length} unavailable</p>}
        <ul className="list-disc space-y-1 pl-5">
          <li>Tammy Holt-Still’s 7 receipts and 19 expenses each total $15,811.06 across Q1 and Q2. The itemized amounts match the two report totals.</li>
          <li>Katherine Yriarte’s 2025 annual report and first two 2026 reports list 30 receipts and 23 expenses. The itemized totals are $14,711.15 received and $9,099.34 spent. The reports include another $865.00 received and $610.65 spent in the small amounts on the two quarterly forms.</li>
        </ul>
        <p>All 79 transaction dates matched. One name differs by a middle initial. We retain the state’s spelling. Both candidates’ Q3 records remain open.</p>
        <div className="flex flex-wrap gap-x-3">
          {checks.filter(p => p.id === 24709 || p.id === 24494).map(p =>
            <Source key={p.id} label={p.label + " · activity"} url={"https://nevadacampaigncontributions.com/candidates/" + p.profile + ".html"} />)}
          <Source url={activity.source} label="Comparison data · JSON" />
        </div>
      </div>
    </details>
  </>;
}

export function IndexReview({ runtime }: { runtime: Runtime | null }) {
  const check = review.contentCheck;
  const entries = Object.values(check.entries).reduce((n, value) => n + value, 0);
  const comparisons = Object.entries(runtime?.probes.sources ?? {}).filter(([key]) => key.startsWith("secondary-"));
  const matched = comparisons.filter(([, value]) => value === "matched").length;
  const changed = comparisons.filter(([, value]) => value === "review").length;
  const missing = comparisons.length - matched - changed;
  const n = review.commission.reduce((sum, row) => sum + row.forms, 0);
  return <div className="my-2 space-y-1 border-l-2 border-[color:var(--dd-teal)] pl-3">
    <p>On {check.checkedOn} we compared {check.reports} state reports for {check.candidates} candidates with our saved copies.
      All {check.lines} summary figures and {entries.toLocaleString("en-US")} itemized entries matched. The selection includes {check.amended} amended reports.</p>
    <details>
      <summary className="cursor-pointer text-[color:var(--dd-blue)]">What this check covered</summary>
      <p>We compared each report’s ID, filer, office, period, amendment flag and 13 summary lines. We checked names, dates, amounts and any category or description in the itemized schedules. The comparison excludes addresses and loan guarantees. It cannot detect a newer report with a different link.</p>
    </details>
    <p>On {review.checkedOn} a direct check of {review.commission.length} Nevada commission indexes matched all {n} reviewed campaign report links, including earlier versions. The state listed Q1 and Q2 for Tammy Holt-Still and Katherine Yriarte. Neither index listed Q3 at that check.</p>
    {comparisons.length > 0 && <p>On {runtime?.probes.attemptedAt?.slice(0, 10)}, a separate directory matched state links and filing dates for {matched} of {comparisons.length} candidates.
      {missing > 0 && " " + missing + " could not be checked."}{changed > 0 && " " + changed + " need review."} This comparison cannot verify the contents of a filing. <Source url="https://www.gopwatchnv.com/county" label="Directory used for comparison" /></p>}
    <ActivityWatch runtime={runtime} />
  </div>;
}

export function districtMinutes(runtime: Runtime | null) {
  const status = runtime?.probes.sources?.["district-77927"];
  const district = "https://washoeschools.community.diligentoneplatform.com";
  const motions = [
    ["Consent", "6–0", "The board approved 16 items in one vote. Items 2.03, 2.07 and 2.15 received separate votes."],
    ["2.03", "6–0", "Trustees approved the 2027 internal audit plan."],
    ["2.07", "6–0", "Trustees approved additional dual credit courses."],
    ["2.15", "2–4", "The first motion coupled the $27,500 scope with a request for a second governance proposal. It failed. Elizabeth Smith and Colleen Westlake voted yes."],
    ["2.15", "5–1", "Trustees approved up to $27,500 for Dr. Thomas Alsbury’s training and superintendent evaluation work. Colleen Westlake voted no."],
    ["3.06", "6–0", "Trustees approved $850,000 for the 2026–27 C Major Projects Program. The agenda identifies a property acquisition on Old Virginia Road."],
  ];
  return {
    title: "Washoe County School District · 2026-12-08",
    value: "Published minutes · 6 motions",
    meta: "Board of Trustees · " + review.checkedOn + " review",
    note: "Two motions concerned the same $27,500 limit. Only the second passed. The separate $850,000 funding decision and the training limit both require payment evidence.",
    search: motions.flat().join(" "),
    content: <>{status === "review" && <p className="text-sm text-[color:var(--dd-amber)]">The published text has changed since review. Check the district minutes for corrections.</p>}
      {status === "unavailable" && <p className="text-sm text-[color:var(--dd-amber)]">The latest check could not retrieve the district minutes.</p>}
      <details className="text-sm">
      <summary className="cursor-pointer text-[color:var(--dd-blue)]">See how the motions differed</summary>
      {motions.map(([item, tally, text]) => <div key={item + tally} className="mt-2 border-t border-[color:var(--dd-border)] pt-2">
        <p className="font-semibold">{item} · {tally === "2–4" ? "Failed" : "Passed"} {tally}</p><p>{text}</p>
      </div>)}
      <p className="mt-2 text-[color:var(--dd-muted)]">Item 5.02 announces the January 12, 2027 meeting. The district posted these minutes. Later approval of the minutes remains unverified.</p>
    </details></>,
    sources: <><Source url={district + "/document/77927"} label="District minutes" />
      <Source url={district + "/document/77796"} label="District agenda" />
      <Source url={district + "/Portal/MeetingInformation.aspx?Id=1499"} label="Meeting file" /></>,
  };
}

const decemberBroadcast = "https://www.youtube.com/watch?v=9i206PBCZyY&t=";

function PlateauEvidence({ runtime }: { runtime: Runtime | null }) {
  const docs: Record<string, { url: string }> = plateau.documents;
  const checks = Object.keys(docs).map(key => runtime?.probes.sources?.["carson-plateau-" + key]);
  const difference = plateau.bid10 - plateau.bid8;
  const check = plateau.possibleCheck;
  return <details className="mt-2 space-y-2 text-sm">
    <summary className="cursor-pointer text-[color:var(--dd-blue)]">Plateau water main · {money(difference)} proposed reimbursement</summary>
    <p>Item {plateau.agenda} · Project {plateau.project}. Campbell’s quote increases from {money(plateau.bid8)} for an 8-inch pipe to {money(plateau.bid10)} for a 10-inch pipe. The proposed reimbursement covers the difference.</p>
    <p>The proposed {money(plateau.limit)} cap leaves {money(plateau.limit - difference)} for eligible changes. The agreement requires written approval of changes before installation and an itemized invoice within 90 days of completion.</p>
    <p>Item 9.b proposes a separate {money(plateau.easement)} for easements. The city signature lines are blank in both packet copies. Signed terms and actual payments remain unverified.</p>
    <p>The {check.asOf} register lists check {check.number} to JC Plateau for {money(check.cents)} as uncleared. Its {check.date} issue date precedes this meeting and the line gives no project ID. We excluded it from project spending.</p>
    {checks.includes("review") && <p className="text-[color:var(--dd-amber)]">A packet attachment changed. Review the current version before relying on these figures.</p>}
    {checks.includes("unavailable") && <p className="text-[color:var(--dd-amber)]">The latest check could not retrieve every attachment.</p>}
    <div className="flex flex-wrap gap-x-3">{plateau.sources.map(s => <Source key={s.label} url={docs[s.doc].url + "#page=" + s.page} label={s.label} />)}</div>
  </details>;
}

export function carsonOpenRecords(runtime: Runtime | null) {
  return watch.pending.map(r => {
    const status = runtime?.probes.sources?.["carson-watch-" + r.day];
    const city = "https://carsoncity.granicus.com/";
    const clip = "?view_id=2&clip_id=" + r.clip;
    const points = references.carson.filter(point => point.clip === r.clip);
    const water = r.clip === plateau.clip;
    const later = r.laterVotes ?? [];
    const document = r.doc === undefined ? undefined : r.documents[r.doc];
    return {
      title: "Carson City · " + r.day, value: r.status, meta: r.body + " · Checked " + watch.checkedOn, note: r.note,
      search: water ? ["Plateau water main", plateau.project, plateau.possibleCheck.number, "Campbell", "easements", money(plateau.limit), money(plateau.bid10 - plateau.bid8)].join(" ") :
        later.flatMap(v => [v.topic, v.outcome]).join(" "),
      content: <>
        {water && <>
          <div className="mt-2 space-y-1 border-l-2 border-[color:var(--dd-amber)] pl-3 text-sm">
            <p className="font-semibold text-[color:var(--dd-amber)]">Provisional outcomes from Carson TV</p>
            <p>The automatic captions record two 4–1 approvals by supervisors. Item 9.a concerns the water main agreement. Item 9.b covers the easements. We are waiting for minutes before assigning individual votes.</p>
            <div className="flex flex-wrap gap-x-3">
              <Source url={decemberBroadcast + "2408s"} label="9.a motion · 40:08" />
              <Source url={decemberBroadcast + "2671s"} label="9.a result · 44:31" />
              <Source url={decemberBroadcast + "2905s"} label="9.b vote · 48:25" />
            </div>
          </div>
          <PlateauEvidence runtime={runtime} />
        </>}
        {(water || r.clip === 2931) && <div className="mt-2 text-sm">
          <p>On December 3, Carson TV’s automatic captions indicate that the Board of Health unanimously approved the September 3 minutes under item 22.a. The written September record still names a different board in its closing line. The approval remains provisional here.</p>
          <Source url={decemberBroadcast + "5526s"} label="Health board motion and result · 1:32:06" />
        </div>}
        {later.length > 0 && <details className="mt-2 space-y-3 text-sm">
          <summary className="cursor-pointer text-[color:var(--dd-blue)]">What supervisors approved later</summary>
          {later.map(v => <div key={v.topic} className="border-l-2 border-[color:var(--dd-teal)] pl-3">
            <h3 className="font-semibold">{v.topic}</h3>
            <p className="mt-1 leading-6">{v.outcome}</p>
            {v.resolution && <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-[color:var(--dd-blue)] hover:underline"
              href={"/records?section=payments&q=" + v.resolution}>Trace the grant payments</Link>}
            <div className="flex flex-wrap gap-x-3">
              {[v.report, v.minutes].map(ref => <Source key={ref.url} url={ref.url + "#page=" + ref.page} label={ref.label} />)}
            </div>
          </div>)}
        </details>}
        {status === "review" ? <p className="text-sm text-[color:var(--dd-amber)]">The archive changed. The new record needs review before it can confirm a vote.</p> :
        status === "unavailable" ? <p className="text-sm text-[color:var(--dd-amber)]">The latest automated check could not verify this listing.</p> : null}
      </>,
      sources: <>
        {document && <Source url={document + "#page=" + r.page} label={r.documents.length === 2 ? "Conflicting approval" : "Available minutes"} />}
        {r.references?.map(ref => <Source key={ref.url} url={ref.url + "#page=" + ref.page} label={ref.label} />)}
        <Source url={r.agenda ?? city + "AgendaViewer.php" + clip} label="Agenda" />
        <Source url={city + "MediaPlayer.php" + clip} label="Recording" />
        {points.map(point => <Source key={point.start}
          url={city + "MediaPlayer.php" + clip + "&entrytime=" + point.start}
          label={"Jump to " + point.item + " · " + point.title} />)}
        {r.agenda && <Source url={watch.district} label="District minutes archive" />}
      </>,
    };
  });
}
