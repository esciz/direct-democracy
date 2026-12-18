import evidence from "../../data/seed/nevada-records-coverage.json";
import review from "../../data/seed/nevada-records-dec-2026.json";

type Profile = {
  id: string; name: string; jurisdictionName: string;
  importedCandidate?: { officeTitle?: string | null; electionDate: string } | null;
};

// Keep the individual state reports distinct from multi-year aggregate totals.
// No fuzzy names, incumbent/official joins, redirects across offices or
// transfer of the prior year's office designation onto a blank form.
export function reviewedFilings(candidate: Profile) {
  const election = candidate.importedCandidate;
  if (!election?.electionDate?.startsWith("2026-") ||
      !["Washoe County", "Washoe County, Nevada"].includes(candidate.jurisdictionName)) return null;
  const identity = evidence.profiles.find(p => p.id === candidate.id &&
    p.ballotName === candidate.name && p.office === election.officeTitle);
  if (!identity) return null;
  const forms = review.reports.filter(r => r.candidate === identity.candidate);
  if (!forms.length) return null;
  const quarters = [1, 2, 3].map(number => {
    const form = forms.find(r => r.period.endsWith("2026 (Report " + number + ")"));
    return { number, form };
  });
  return {
    name: identity.candidate, quarters, asOf: review.asOf,
    href: "/records?section=campaigns&q=" + encodeURIComponent(identity.candidate),
  };
}
