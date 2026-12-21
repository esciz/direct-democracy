import Link from "next/link";
import { CalendarDays, Landmark, Wallet } from "lucide-react";
import type { NewsEvidence } from "@/lib/news/evidence";
import type { Research } from "@/lib/news/review";
import { researchNews } from "@/lib/news/research";
import { regionFor } from "@/lib/news/regions";
import type { Headline } from "@/lib/news/coverage";

const action="inline-flex min-h-10 items-center text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const labels={decision:"Official announcement",agenda:"Agenda item",official:"Officeholder",authorization:"Amount authorized",payment:"Payment recorded"};

function RecordLinks({links}:{links:NewsEvidence[]}) {
  return links.map(record=><div data-news-record={record.kind} key={[record.kind,record.href,record.title,record.detail].join("/")}
    className="mt-2 text-sm leading-6">
    <p className="text-xs font-semibold text-[var(--dd-muted)]">{labels[record.kind]}{record.date && <> · <time dateTime={record.date}>{record.date}</time></>}</p>
    {record.kind==="decision" ? <p className="font-bold">{record.title}</p> :
      <Link href={record.href} className="font-bold text-[var(--dd-blue)] hover:underline">{record.title}</Link>}
    <p>{record.detail}</p>
    <div className="flex flex-wrap gap-x-5">
      {record.kind==="decision" && record.href.startsWith("/events/") &&
        <Link href={record.href} className={action}>Meeting record →</Link>}
      <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer" className={action}>
        {record.kind==="decision"?"Official release":"Check source"} ↗
      </a>
    </div>
  </div>);
}

export function NewsRecords({research,communityId="carson-city"}:{research:Research;communityId?:string}) {
  const region=regionFor(communityId);
  if (!region) return null;
  const location=encodeURIComponent(region.communityId);
  const {agendasAvailable,accountabilityAvailable}=research;
  // Keep the reader in this edition when opening a meeting or officeholder.
  // Leave the evidence itself and existing timeline filters unchanged.
  const links=research.links.map(record=>/^\/(events|officials)\/[^?#]+$/.test(record.href)
    ? {...record,href:record.href+"?communityId="+location}
    : record);
  const decisions=links.filter(r=>r.kind==="decision");
  const meetings=links.filter(r=>r.kind==="agenda"), people=links.filter(r=>r.kind==="official"),
    money=links.filter(r=>r.kind==="authorization" || r.kind==="payment");
  const heading="flex items-center gap-2 font-semibold";
  const note="text-sm leading-6 text-[var(--dd-muted)]";
  return <section className="dd-panel space-y-3 rounded-2xl p-4 sm:p-5 [overflow-wrap:anywhere]" data-news-records>
    <h2 className="text-xl font-bold tracking-tight">What the public records show</h2>
    <div className="space-y-3 divide-y divide-[var(--dd-border)]">
      {decisions.length>0 && <div>
        <h3 className={heading}><Landmark size={17} aria-hidden/>Reported decision</h3>
        <RecordLinks links={decisions}/>
        <p className={note}>An official announcement alone does not establish individual votes or payments.</p>
      </div>}
      <div className={decisions.length?"pt-3":undefined}>
        <h3 className={heading}><CalendarDays size={17} aria-hidden/>Upcoming decisions</h3>
        <RecordLinks links={meetings}/>
        <p className={note}>{!agendasAvailable?"The agenda index is unavailable.":meetings.length?
          "An agenda can change. A listed item does not establish the outcome.":"No matching upcoming item in the agendas we’ve indexed. Some meetings may still be missing an agenda."}</p>
        <Link className={action} href={"/events?communityId="+location+"&source=official"}>Browse {region.name} meetings →</Link>
      </div>
      <div className="pt-3">
        <h3 className={heading}><Landmark size={17} aria-hidden/>Officials connected to the story</h3>
        <RecordLinks links={people}/>
        {!people.length && <p className={note}>{!accountabilityAvailable?"The official directory check is unavailable.":"No official could be linked by name and role in the available sources."}</p>}
      </div>
      <div className="pt-3">
        <h3 className={heading}><Wallet size={17} aria-hidden/>Public spending</h3>
        <RecordLinks links={money}/>
        <p className={note}>{!accountabilityAvailable?"The spending check is unavailable.":!money.length?
          "No matching authorization or payment in the reviewed "+region.name+" records. Other records may exist.":
          !money.some(r=>r.kind==="payment")?"No matching payment in the reviewed records. An authorization alone does not show what was spent.":
          !money.some(r=>r.kind==="authorization")?"The reviewed records do not establish an authorized amount.":"An authorization and a payment can cover different periods or portions of a project."}</p>
        <Link href={"/accountability?view=timeline&communityId="+location} className={action}>Explore the spending timeline →</Link>
      </div>
    </div>
  </section>;
}

export async function ArticleRecords({item,communityId}:{item:Headline;communityId:string}) {
  const research=await researchNews([item],Date.now(),communityId);
  return <NewsRecords research={research.get(item.sourceUrl)!} communityId={communityId}/>;
}
