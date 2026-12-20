import observed from "../../data/seed/nevada-sos-observations-2026.json";
import standalone from "../../data/seed/nevada-sos-standalone-2026.json";
import totals from "../../data/seed/nevada-sos-cumulative-2026.json";
import archived from "../../data/seed/nevada-sos-archived-2026.json";
import { sosReportKey, type DirectIdentity } from "./direct-filings";

const observedRows = [...observed.reports, ...standalone.reports];
const byKey = new Map([...observedRows, ...archived.reports].map(r => [sosReportKey(r.sourceUrl),r]));
const cumulative = new Map(totals.reports.map(r => [sosReportKey(r.sourceUrl),r]));
if (totals.observedOn !== observed.observedOn || totals.observedOn !== standalone.observedOn ||
    cumulative.size !== totals.reports.length || cumulative.size !== observedRows.length ||
    observedRows.some(r=>!cumulative.has(sosReportKey(r.sourceUrl))) ||
    byKey.has(null) || byKey.size !== observedRows.length + archived.reports.length)
  throw new Error("invalid_cumulative_inventory");

// Verify individual line amounts even when an offsetting correction leaves the
// two published totals unchanged. A recheck cannot silently reuse older lines.
export function matchesObservedLines(url:string, lines:number[], raised:number, spent:number) {
  const k=sosReportKey(url);
  const form=byKey.get(k), ytd=cumulative.get(k);
  return !!k && (!form || (lines.length===12 && form.linesCents.every((v,i)=>lines[i]===v))) &&
    (!ytd || (ytd.raisedCents===raised && ytd.spentCents===spent));
}

type Report = Pick<DirectIdentity, "sourceUrl"|"candidate"|"office"|"periodStart"|"raisedCents"|"spentCents">;
export function checkQuarters(reports:Report[], source:ReadonlyMap<string|null,typeof totals.reports[number]>=cumulative) {
  // Only use published quarters from the same dated viewer review. No directory
  // aliases, cumulative estimates of a missing quarter, or implied cash balance.
  const period=(r:Report,m:string)=>JSON.stringify([r.candidate,r.office,r.periodStart.slice(0,4),m]);
  const byPeriod=new Map<string,Report>();
  for (const r of reports) {
    const key=period(r,r.periodStart.slice(5,7));
    if (byPeriod.has(key)) throw new Error("duplicate_quarter");
    byPeriod.set(key,r);
  }
  return reports.flatMap(r=>{
    const current=source.get(sosReportKey(r.sourceUrl));
    if (!current) return [];
    const month=Number(r.periodStart.slice(5,7));
    const prior=byPeriod.get(period(r,String(month-3).padStart(2,"0")));
    const before=prior && source.get(sosReportKey(prior.sourceUrl));
    if (![current.raisedCents,current.spentCents].every(n=>Number.isSafeInteger(n)&&n>=0) ||
        current.raisedCents<r.raisedCents || current.spentCents<r.spentCents ||
        ((month===1 || before) && (
          current.raisedCents-(before?.raisedCents ?? 0)!==r.raisedCents ||
          current.spentCents-(before?.spentCents ?? 0)!==r.spentCents))) throw new Error("state_cumulative_mismatch");
    return [{sourceUrl:r.sourceUrl, throughRaisedCents:current.raisedCents, throughSpentCents:current.spentCents,
      priorUrl:before ? prior!.sourceUrl : null,
      result:month===1?"first_quarter":before?"adjacent_match":"prior_unavailable"}];
  });
}
