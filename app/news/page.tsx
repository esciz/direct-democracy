import Link from "next/link";
import { Search } from "lucide-react";
import { NewsTile, publisherLabel } from "@/components/domain/local-news";
import { isFeature, newsDate } from "@/lib/news/coverage";
import { readLocalNews } from "@/lib/news/read-edition";
import { carsonCenter } from "@/lib/news/featured";
import { regionFor, regions } from "@/lib/news/regions";
import { getCurrentSessionUser } from "@/lib/server/auth-session";
import { isGuestUser } from "@/lib/auth/session";

export const dynamic="force-dynamic";
export const metadata={title:"Local news | Direct Your Democracy"};

function newsIndex(communityId:string, q="") {
  const params=new URLSearchParams({communityId});
  if (q) params.set("q",q);
  return "/news?"+params;
}

async function defaultPlace() {
  const user=await getCurrentSessionUser().catch(()=>null);
  if (!user || isGuestUser(user)) return carsonCenter.communityId;
  return user.primaryCommunityId || user.jurisdictionName;
}

export default async function LocalNewsPage({searchParams}:{searchParams:Promise<{q?:string;communityId?:string}>}) {
  const params=await searchParams;
  const selected=params.communityId===undefined ? await defaultPlace() : params.communityId;
  const region=typeof selected==="string" ? regionFor(selected) : undefined;
  const q=typeof params.q==="string" ? params.q.trim().slice(0,100) : "";
  const chooser=<nav className="flex flex-wrap gap-2" aria-label="News by community">
    {regions.map(place=><Link key={place.communityId} href={newsIndex(place.communityId,q)}
      aria-current={region?.communityId===place.communityId?"page":undefined}
      className={(region?.communityId===place.communityId?"dd-button-primary":"dd-button-secondary")+" inline-flex min-h-11 items-center px-4 py-2 text-sm font-semibold"}>
      {place.name}
    </Link>)}
  </nav>;
  if (!region) return <div className="mx-auto max-w-4xl space-y-5 pb-10 text-[var(--dd-text)]">
    <h1 className="dd-title">Local news</h1>
    <p>News coverage isn’t available for this community yet. Choose an edition to browse.</p>
    {chooser}
  </div>;
  const {edition,items,questions,interpretations}=await readLocalNews(region.communityId);
  const terms=q.toLowerCase().split(/\s+/);
  const matches=items.filter(row=>{
    const prompt=questions.get(row.sourceUrl);
    const brief=interpretations.get(row.sourceUrl);
    const text=[row.title,row.category,region.name,publisherLabel(row),prompt?.question,prompt?.context,brief?.summary,brief?.impact,
      isFeature(row)?carsonCenter.context+" waterless cooling US-50":""].join(" ").toLowerCase();
    return terms.every(word=>text.includes(word));
  });
  const fresh=edition && Date.now()-Date.parse(edition.checkedAt)<4*3600_000;
  const featured=matches.find(r=>isFeature(r) && Date.now()-Date.parse(r.publishedAt)<7*86400_000);
  const feed="/feed?type=media&community="+encodeURIComponent(region.name)+
    (region.communityId===carsonCenter.communityId?"":"&communityId="+encodeURIComponent(region.communityId));
  return <div className="mx-auto max-w-4xl space-y-5 pb-10 text-[var(--dd-text)]">
    <header className="space-y-3">
      <p className="dd-kicker">{region.name} · Nevada</p>
      <h1 className="dd-title">Local news</h1>
      {chooser}
      <p className="max-w-2xl leading-6">Follow local decisions, check the original sources and join public discussions.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--dd-muted)]">
        <p>{edition ? <>Checked {newsDate(edition.checkedAt)}{!fresh?" · Refresh overdue":""}
          {edition.sources.length<region.sources.length?" · Partial coverage":""}</> :
          items.length?"Live headlines are unavailable. Showing saved coverage.":"Live headlines are unavailable. Please check back later."}</p>
        <Link href={"/issues/tracker?communityId="+region.communityId} className="inline-flex min-h-10 items-center font-semibold text-[var(--dd-blue)]">Track local issues →</Link>
        <Link href={feed} className="inline-flex min-h-10 items-center font-semibold text-[var(--dd-blue)]">News in the civic feed →</Link>
      </div>
    </header>
    <form role="search" action="/news" className="flex flex-wrap gap-2">
      <input type="hidden" name="communityId" value={region.communityId}/>
      <input key={q} className="dd-input min-w-0 flex-1 basis-52 px-3 py-2" name="q" defaultValue={q} maxLength={100} aria-label="Search local news" placeholder="Search headlines and topics"/>
      <button className="dd-button-primary inline-flex items-center gap-2 px-4 py-2"><Search size={16} aria-hidden/>Search</button>
      {q && <Link className="inline-flex min-h-10 items-center px-2 text-[var(--dd-blue)]" href={newsIndex(region.communityId)}>Clear</Link>}
    </form>
    {featured && <NewsTile item={featured} region={region} interpretation={interpretations.get(featured.sourceUrl)}/>}
    {matches.some(row=>row!==featured) && <h2 className="text-xl font-bold">{q?"Search results":"Recent coverage"}</h2>}
    {matches.filter(row=>row!==featured).map(item=><NewsTile key={item.sourceUrl} region={region} item={item}
      interpretation={interpretations.get(item.sourceUrl)} question={questions.get(item.sourceUrl)}/>)}
    {!matches.length && (edition||items.length>0) && <p className="dd-panel rounded-xl p-5">{q?"No matching local headlines. Try a different search.":"No local headlines matched the coverage rules in the latest check."}</p>}
  </div>;
}
