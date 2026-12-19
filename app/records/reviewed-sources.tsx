import Link from "next/link";
import watch from "@/data/seed/carson-minutes-watch.json";
import roles from "@/data/seed/nevada-company-roles.json";
import review from "@/data/seed/nevada-filing-review.json";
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
    content: <div className="space-y-1 border-l-2 border-teal-300/50 pl-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-200">Nevada name match · checked {roles.checked}</p>
      <p className="font-semibold">{title}</p>
      <p>{officers}</p>
      <p className="text-xs text-slate-400">{company.officerDates ? "Registry update dates appear beside each name." : "Registry update · " + company.updated}</p>
      {management && <>
        <p className="pt-1">{second}</p>
        <p className="text-xs text-slate-400">Registry update · {management.updated}</p>
      </>}
      {timing && <p className="text-amber-200">At least one role was updated after this receipt. The listing cannot establish who held that role on the contribution date.</p>}
      <p className="text-slate-400">The registration gives no ownership percentages. A matching name alone cannot identify the payer.</p>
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
    <div className="flex flex-wrap gap-x-3">
      <Source url={review.swd.original} label="Original report" />
      <Source url={review.swd.index} label="Duncan filing history" />
      <Source url={review.swd.payee} label="Separate expense" />
    </div>
  </div>;
}

export function IndexReview({ runtime }: { runtime: Runtime | null }) {
  const check = review.contentCheck;
  const entries = Object.values(check.entries).reduce((n, value) => n + value, 0);
  const comparisons = Object.entries(runtime?.probes.sources ?? {}).filter(([key]) => key.startsWith("secondary-"));
  const matched = comparisons.filter(([, value]) => value === "matched").length;
  const changed = comparisons.filter(([, value]) => value === "review").length;
  const missing = comparisons.length - matched - changed;
  const n = review.commission.reduce((sum, row) => sum + row.forms, 0);
  return <div className="my-2 space-y-1 border-l-2 border-teal-300/50 pl-3">
    <p>On {check.checkedOn} we compared {check.reports} state reports for {check.candidates} candidates with our saved copies.
      All {check.lines} summary figures and {entries.toLocaleString("en-US")} itemized entries matched. The selection includes {check.amended} amended reports.</p>
    <details>
      <summary className="cursor-pointer text-cyan-200">What this check covered</summary>
      <p>We compared each report’s ID, filer, office, period, amendment flag and 13 summary lines. We checked names, dates, amounts and any category or description in the itemized schedules. The comparison excludes addresses and loan guarantees. It cannot detect a newer report with a different link.</p>
    </details>
    <p>On {review.checkedOn} a direct check of {review.commission.length} Nevada commission indexes matched all {n} reviewed campaign report links, including earlier versions. The state listed Q1 and Q2 for Tammy Holt-Still and Katherine Yriarte. Neither index listed Q3 at that check.</p>
    {comparisons.length > 0 && <p>On {runtime?.probes.attemptedAt?.slice(0, 10)}, a separate directory matched state links and filing dates for {matched} of {comparisons.length} candidates.
      {missing > 0 && " " + missing + " could not be checked."}{changed > 0 && " " + changed + " need review."} This comparison cannot verify the contents of a filing. <Source url="https://www.gopwatchnv.com/county" label="Directory used for comparison" /></p>}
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
    content: <>{status === "review" && <p className="text-sm text-amber-200">The published text has changed since review. Check the district minutes for corrections.</p>}
      {status === "unavailable" && <p className="text-sm text-amber-200">The latest check could not retrieve the district minutes.</p>}
      <details className="text-sm">
      <summary className="cursor-pointer text-cyan-200">See how the motions differed</summary>
      {motions.map(([item, tally, text]) => <div key={item + tally} className="mt-2 border-t border-white/10 pt-2">
        <p className="font-semibold">{item} · {tally === "2–4" ? "Failed" : "Passed"} {tally}</p><p>{text}</p>
      </div>)}
      <p className="mt-2 text-slate-400">Item 5.02 announces the January 12, 2027 meeting. The district posted these minutes. Later approval of the minutes remains unverified.</p>
    </details></>,
    sources: <><Source url={district + "/document/77927"} label="District minutes" />
      <Source url={district + "/document/77796"} label="District agenda" />
      <Source url={district + "/Portal/MeetingInformation.aspx?Id=1499"} label="Meeting file" /></>,
  };
}

function PlateauEvidence({ runtime }: { runtime: Runtime | null }) {
  const docs: Record<string, { url: string }> = plateau.documents;
  const checks = Object.keys(docs).map(key => runtime?.probes.sources?.["carson-plateau-" + key]);
  const difference = plateau.bid10 - plateau.bid8;
  const check = plateau.possibleCheck;
  return <details className="mt-2 space-y-2 text-sm">
    <summary className="cursor-pointer text-cyan-200">Plateau water main · {money(difference)} proposed reimbursement</summary>
    <p>Item {plateau.agenda} · Project {plateau.project}. Campbell’s quote increases from {money(plateau.bid8)} for an 8-inch pipe to {money(plateau.bid10)} for a 10-inch pipe. The proposed reimbursement covers the difference.</p>
    <p>The proposed {money(plateau.limit)} cap leaves {money(plateau.limit - difference)} for eligible changes. The agreement requires written approval of changes before installation and an itemized invoice within 90 days of completion.</p>
    <p>Item 9.b proposes a separate {money(plateau.easement)} for easements. The city signature lines are blank in both packet copies. The board’s final actions and the amounts paid remain unverified.</p>
    <p>The {check.asOf} register lists check {check.number} to JC Plateau for {money(check.cents)} as uncleared. Its {check.date} issue date precedes this meeting and the line gives no project ID. We excluded it from project spending.</p>
    {checks.includes("review") && <p className="text-amber-200">A packet attachment changed. Review the current version before relying on these figures.</p>}
    {checks.includes("unavailable") && <p className="text-amber-200">The latest check could not retrieve every attachment.</p>}
    <div className="flex flex-wrap gap-x-3">{plateau.sources.map(s => <Source key={s.label} url={docs[s.doc].url + "#page=" + s.page} label={s.label} />)}</div>
  </details>;
}

export function carsonOpenRecords(runtime: Runtime | null) {
  return watch.pending.map(r => {
    const status = runtime?.probes.sources?.["carson-watch-" + r.day];
    const city = "https://carsoncity.granicus.com/";
    const clip = "?view_id=2&clip_id=" + r.clip;
    const water = r.clip === plateau.clip;
    const later = r.laterVotes ?? [];
    const document = r.doc === undefined ? undefined : r.documents[r.doc];
    return {
      title: "Carson City · " + r.day, value: r.status, meta: r.body + " · Checked " + watch.checkedOn, note: r.note,
      search: water ? ["Plateau water main", plateau.project, plateau.possibleCheck.number, "Campbell", "easements", money(plateau.limit), money(plateau.bid10 - plateau.bid8)].join(" ") :
        later.flatMap(v => [v.topic, v.outcome]).join(" "),
      content: <>
        {water && <PlateauEvidence runtime={runtime} />}
        {later.length > 0 && <details className="mt-2 space-y-3 text-sm">
          <summary className="cursor-pointer text-cyan-200">What supervisors approved later</summary>
          {later.map(v => <div key={v.topic} className="border-l-2 border-teal-300/50 pl-3">
            <h3 className="font-semibold">{v.topic}</h3>
            <p className="mt-1 leading-6">{v.outcome}</p>
            {v.resolution && <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-cyan-200 hover:underline"
              href={"/records?section=payments&q=" + v.resolution}>Trace the grant payments</Link>}
            <div className="flex flex-wrap gap-x-3">
              {[v.report, v.minutes].map(ref => <Source key={ref.url} url={ref.url + "#page=" + ref.page} label={ref.label} />)}
            </div>
          </div>)}
        </details>}
        {status === "review" ? <p className="text-sm text-amber-200">The archive changed. The new record needs review before it can confirm a vote.</p> :
        status === "unavailable" ? <p className="text-sm text-amber-200">The latest automated check could not verify this listing.</p> : null}
      </>,
      sources: <>
        {document && <Source url={document + "#page=" + r.page} label={r.documents.length === 2 ? "Conflicting approval" : "Available minutes"} />}
        {r.references?.map(ref => <Source key={ref.url} url={ref.url + "#page=" + ref.page} label={ref.label} />)}
        <Source url={r.agenda ?? city + "AgendaViewer.php" + clip} label="Agenda" />
        <Source url={city + "MediaPlayer.php" + clip} label="Recording" />
        {r.agenda && <Source url={watch.district} label="District minutes archive" />}
      </>,
    };
  });
}
