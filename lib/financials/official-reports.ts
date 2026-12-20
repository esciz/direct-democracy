import evidence from "../../data/seed/nevada-records-coverage.json";
import review from "../../data/seed/nevada-records-dec-2026.json";
import { sourceDate } from "./source-cache";

// Only the offices in the reviewed candidate crosswalk are eligible. In
// particular, retain the district and never move prior-office or blank forms.
const filingOffice: Record<string, string> = {
  "County Assessor": "Assessor, Washoe County",
  "County Clerk": "County Clerk, Washoe County",
  "County District Attorney": "District Attorney, Washoe County",
  "County Public Administrator": "Public Administrator, Washoe County",
  "County Recorder": "Recorder, Washoe County",
  "County Treasurer": "Treasurer, Washoe County",
  "Washoe County School Board, District F At-Large": "Washoe County School Board Trustee, District F",
};
const quarters = [
  ["Jan to Mar", "01-01", "03-31"], ["Apr to Jun", "04-01", "06-30"],
  ["Jul to Sep", "07-01", "09-30"], ["Oct to Dec", "10-01", "12-31"],
];
type Profile = {
  entityType: string; entityId: string; name: string; office: string; jurisdiction: string; electionYear: number;
};

// Keep a state report independent of the cycle snapshot. Its review date is
// not a live retrieval date, and the refund is already in the reported amount.
export function officialQuarterlyReports(profile: Profile, records = review.reports) {
  if (profile.entityType !== "candidate" || profile.electionYear !== 2026 ||
      !["Washoe County", "Washoe County, Nevada"].includes(profile.jurisdiction)) return [];
  const matches = evidence.profiles.filter(p => p.id === profile.entityId && p.office === profile.office &&
    (profile.name === p.ballotName || profile.name === p.ballotName.split(", ").reverse().join(" ")));
  if (matches.length !== 1) return [];
  const office = /^County Commissioner, District \d+$/.test(profile.office)
    ? "Washoe " + profile.office : filingOffice[profile.office];
  if (!office) return [];
  const { candidate } = matches[0];
  const year = profile.electionYear;
  return quarters.flatMap(([label, start, end], index) => {
    const reportingPeriod = label + " " + year + " (Report " + (index + 1) + ")";
    const periodStart = year + "-" + start;
    const periodEnd = year + "-" + end;
    if (periodEnd > review.through) return [];
    const versions = records.filter(r => r.candidate === candidate && r.scope === "Washoe" &&
      r.office === office && r.period === reportingPeriod);
    const selected = versions.length === 1 ? versions : versions.filter(r => r.amended);
    if (selected.length !== 1) return [];
    const r = selected[0];
    const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(r.filed);
    const filedOn = date && sourceDate([date[3], date[1].padStart(2, "0"), date[2].padStart(2, "0")].join("-"));
    if (!filedOn || filedOn < periodEnd || filedOn > review.asOf ||
        !/^https:\/\/www\.nvsos\.gov\/SOSCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?syn=(?:[a-z0-9]|%[a-f\d]{2})+$/i.test(r.url) ||
        records.some(other => other !== r && other.url === r.url) ||
        ![r.raised, r.spent, r.refund].every(n => Number.isSafeInteger(n) && n >= 0) ||
        typeof r.amended !== "boolean") return [];
    return [{
      sourceKind: "nevada_sos" as const, sourceUrl: r.url, reviewedOn: review.asOf,
      candidate, office, reportingPeriod, periodStart, periodEnd, filedOn, amended: r.amended,
      raisedCents: r.raised, spentCents: r.spent, refundIncludedCents: r.refund,
    }];
  });
}

export type OfficialReport = ReturnType<typeof officialQuarterlyReports>[number];

export function officialReportCounts(records: Array<{ campaignFinance: { snapshot: unknown; officialReports?: OfficialReport[] } }>) {
  const covered = records.filter(r => r.campaignFinance.officialReports?.length);
  return {
    entitiesWithOfficialReports: covered.length,
    officialReportCount: covered.reduce((sum, r) => sum + (r.campaignFinance.officialReports?.length ?? 0), 0),
    entitiesWithOfficialReportsWithoutSnapshot: covered.filter(r => !r.campaignFinance.snapshot).length,
  };
}
