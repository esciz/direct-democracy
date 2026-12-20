import { sourceDate } from "./source-cache";

// Discovery only. The directory is not the reporting authority. Never ingest
// its rounded dollar figures, donor tables, party labels or claims as filings.
export const legislativeDirectory = "https://www.gopwatchnv.com/legislature";
export type FilingLead = {
  status: "needs_official_review";
  directoryUrl: string; directoryRetrievedAt: string | null;
  sourceUrl: string; listedReport: string; listedFiledOn: string;
};
type Entry = { name: string; seat: string; year: number; leads: FilingLead[] };

export function parseLegislativeIndex(html: string, retrievedAt: string | null) {
  const year = Number(html.match(/Nevada Legislature · (20\d{2}) general election · Secretary of State C&amp;E filings/)?.[1]);
  const entries: Entry[] = [];
  if (!year) return entries;
  for (const [, block] of html.matchAll(/<details class="car">([\s\S]*?)<\/details>/g)) {
    if (block.includes("<details") || block.split('<span class="nm">').length !== 2 ||
        block.split('<span class="meta">').length !== 2) continue;
    const name = block.match(/<span class="nm">([^<]{1,128})<\/span>/)?.[1].trim();
    const seat = block.match(/<span class="meta">[^<]*? · ((?:Assembly|Senate) District \d{1,2})<\/span>/)?.[1];
    if (!name || !seat) continue;
    const leads: FilingLead[] = [];
    for (const [, url, label, month, day, filedYear] of block.matchAll(/<a class="chip" href="([^"]{1,512})"[^>]*>(Report [1-4](?: \(Amended\))?)<small>filed (\d{1,2})\/(\d{1,2})\/(20\d{2})<\/small><\/a>/g)) {
      if (!/^https:\/\/www\.nvsos\.gov\/SOSCandidateServices\/AnonymousAccess\/ViewCCEReport\.aspx\?syn=(?:[a-z0-9]|%[a-f\d]{2})+$/i.test(url)) continue;
      const listedFiledOn = sourceDate([filedYear, month.padStart(2, "0"), day.padStart(2, "0")].join("-"));
      const quarter = Number(label[7]);
      const periodEnd = year + "-" + ["03-31", "06-30", "09-30", "12-31"][quarter - 1];
      if (!listedFiledOn || listedFiledOn < periodEnd || (retrievedAt && listedFiledOn > retrievedAt.slice(0, 10)) ||
          Number(filedYear) !== (quarter === 4 ? year + 1 : year)) continue;
      leads.push({ status: "needs_official_review", directoryUrl: legislativeDirectory,
        directoryRetrievedAt: retrievedAt, sourceUrl: url, listedReport: label, listedFiledOn });
    }
    entries.push({ name, seat, year, leads });
  }
  // Links repeated under different names or labels cannot establish identity.
  const urls = new Map<string, number>();
  for (const entry of entries) for (const lead of entry.leads) urls.set(lead.sourceUrl, (urls.get(lead.sourceUrl) ?? 0) + 1);
  for (const entry of entries) entry.leads = entry.leads.filter(lead => urls.get(lead.sourceUrl) === 1);
  return entries;
}

export function legislativeLeads(index: Entry[], entity: { name: string; office: string; jurisdiction: string; electionYear: number }) {
  if (entity.jurisdiction !== "Nevada") return [];
  const district = /^(?:State|Nevada) (Assembly|Senate),? District (\d{1,2})$/.exec(entity.office);
  if (!district) return [];
  const seat = district[1] + " District " + district[2];
  const matches = index.filter(item => item.name === entity.name && item.seat === seat && item.year === entity.electionYear);
  return matches.length === 1 ? matches[0].leads : [];
}
