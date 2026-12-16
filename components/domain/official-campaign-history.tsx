import type { CampaignFinanceSourceCardData } from "@/lib/civic-data/profile-source-cards";
import { formatRecordDate } from "@/lib/officials/carson-board";
import { CampaignFinanceSourceCard } from "./campaign-finance-source-card";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });
const link = "text-sm font-semibold text-cyan-200 hover:underline";

export function OfficialCampaignHistory({ data, electionYear }: { data: CampaignFinanceSourceCardData; electionYear?: number }) {
  if (!data.coverageSnapshot && !data.sourceUrl && !data.sourceLinks.length && !data.personalFinancialDisclosure.sourceUrl &&
      !data.financialSnapshot && !data.fundingBreakdown && !data.cycleHistory.length && !data.filingCount) {
    return (
      <section id="campaign-finance" className="dd-panel-muted scroll-mt-28 rounded-2xl p-5">
        <h2 className="text-xl font-semibold text-slate-50">Campaign funding</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">We haven’t matched campaign reports to this officeholder. How much they raised or spent is unknown.</p>
      </section>
    );
  }
  if (!data.coverageSnapshot || (data.financialSnapshot && !data.cycleHistory.length)) {
    return <div id="campaign-finance" className="scroll-mt-28"><CampaignFinanceSourceCard data={data} /></div>;
  }
  const history = [...data.cycleHistory].sort((a, b) => Number(b.cycleYear === electionYear) - Number(a.cycleYear === electionYear) || b.cycleYear - a.cycleYear);
  const checked = data.lastCheckedAt?.slice(0, 10);
  const disclosure = data.personalFinancialDisclosure;
  return (
    <section id="campaign-finance" className="dd-panel-muted min-w-0 scroll-mt-28 rounded-2xl p-4 sm:p-6">
      <h2 className="text-xl font-semibold text-slate-50">Campaign funding</h2>
      {history.length ? (
        <>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            {data.financialSnapshot?.sourceKind === "transparency_usa" ? "Estimates from Transparency USA" : history[0].sourceName}
            {checked && Number.isFinite(Date.parse(checked)) ? " · Snapshot from " + formatRecordDate(checked) : " · Snapshot date unavailable"}
          </p>
          <table className="mt-4 w-full text-right text-sm tabular-nums text-slate-100">
            <thead className="text-xs uppercase tracking-wider text-slate-400">
              <tr><th scope="col" className="pb-2 text-left">Cycle</th><th scope="col" className="pb-2">Raised</th><th scope="col" className="pb-2">Spent</th></tr>
            </thead>
            <tbody>
              {history.map(row => (
                <tr key={row.cycleYear} className="border-t border-white/10">
                  <th scope="row" className="py-3 pr-1 text-left">
                    {row.sourceUrl ? <a className={link} href={row.sourceUrl} target="_blank" rel="noreferrer" aria-label={row.reportingPeriod + " at " + row.sourceName}>{row.cycleYear} ↗</a> : row.cycleYear}
                    {row.cycleYear === electionYear && <span className="block text-xs font-medium text-slate-300">Election</span>}
                    {((checked && checked < row.cycleYear + "-12-31") || (row.isCurrentCycle && !row.periodEnd)) && <span className="block text-xs font-medium text-amber-200">Partial</span>}
                  </th>
                  <td className="py-3 pl-1">{money.format(row.totalRaised)}</td>
                  <td className="py-3 pl-1">{money.format(row.totalSpent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-white/10 pt-3 text-xs leading-5 text-slate-400">
            Each link opens the two-year cycle ending in the year shown. Partial totals may miss later filings. Donor details still need review.
          </p>
          {data.freshnessNote && <p className="mt-2 text-xs leading-5 text-amber-200">{data.freshnessNote}</p>}
        </>
      ) : <p className="mt-2 text-sm leading-6 text-slate-300">We haven’t matched a report with campaign totals yet. The amount raised and spent is unknown.</p>}
      {data.sourceUrl && <a className={link + " mt-4 inline-flex"} href={data.sourceUrl.includes("nvsos.gov/elections/aurora-public-search") ? "https://www.nvsos.gov/SOSCandidateServices/AnonymousAccess/CEFDSearchUU/Search.aspx" : data.sourceUrl} target="_blank" rel="noreferrer">Search official filings ↗</a>}
      {disclosure.sourceUrl && (
        <details className="mt-4 border-t border-white/10 pt-3 text-sm">
          <summary className="cursor-pointer font-medium text-slate-300">Personal financial disclosures</summary>
          <p className="my-2 leading-6 text-slate-400">Personal disclosures cover the officeholder’s financial interests separately from campaign funds.</p>
          <a href={disclosure.sourceUrl} target="_blank" rel="noreferrer" className={link}>Disclosure search ↗</a>
          {disclosure.filingSummaries.map((filing, index) => filing.url && <a key={index} href={filing.url} target="_blank" rel="noreferrer" className={link + " mt-2 block"}>{filing.name} ↗</a>)}
        </details>
      )}
    </section>
  );
}
