// Render public pages with isolated feeds and approval fixtures. No live credentials or storage.
const assert=require("node:assert/strict");
const Module=require("node:module");
const {createElement}=require("react");
const {renderToReadableStream}=require("react-dom/server");
const {carsonCenter}=require("../lib/news/featured.ts");
const {reviewedStory}=require("../lib/news/coverage.ts");
const {requireRegion}=require("../lib/news/regions.ts");
const {headlineId}=require("../lib/news/screen.ts");

const county="washoe-county";
const change={category:"Government",title:"Washoe County considers library hours",publishedAt:"2026-12-20T14:00:00Z",
  sourceUrl:"https://thisisreno.com/2026/12/local-hours/",excerpt:"Private source excerpt"};
const notice={...change,title:"County meeting summary",sourceUrl:"https://washoelife.washoecounty.gov/washoe-county/meeting-summary/"};
const address="/news/"+headlineId(change)+"?communityId="+county;
const interpretation={summary:"Editor approved summary",impact:"Editor approved impact",assisted:true,approvedAt:"2026-12-21T02:00:00Z"};
const prompt={question:"Should the library open earlier?",context:"Reviewed context",
  discussionHref:"/discussions?communityId="+county+"&topic=example",debateHref:"/debates?communityId="+county+"&from=example"};
let viewer=null,approved=false,discussion=false;
let query=new URLSearchParams();
const empty=async()=>[];
const mocks={
  "server-only":{},
  "next/navigation":{notFound:()=>{throw Error("not found")},usePathname:()=>"/news",useSearchParams:()=>query},
  "@/lib/server/auth-session":{getCurrentSessionUser:async()=>viewer,getCurrentFeedViewer:async()=>viewer??{id:"user_guest_browse",jurisdictionName:"Nevada"}},
  "@/lib/community/local-brief":{localBrief:()=>({today:"2026-12-21",updates:[]}),briefDate:d=>d},
  "@/lib/news/read-edition":{readLocalNews:async id=>{
    const region=requireRegion(id);
    const local=id===county;
    return {region,edition:{checkedAt:"2026-12-21T03:00:00Z",sources:region.sources.map(s=>s.url)},
      items:local?[change,notice]:[reviewedStory],questions:new Map(local?
        (discussion?[[change.sourceUrl,prompt]]:[]):[[reviewedStory.sourceUrl,carsonCenter]]),
      interpretations:new Map(local&&approved?[[change.sourceUrl,interpretation]]:[])};
  }},
  "@/lib/news/research":{researchNews:async([row],_,id)=>{
    assert.equal(id,row===reviewedStory?"carson-city":county);
    const decision={kind:"decision",title:"Reported meeting outcome",detail:"Official release only",href:"/events/meeting-local-test",sourceUrl:notice.sourceUrl};
    return new Map([[row.sourceUrl,{agendasAvailable:true,accountabilityAvailable:true,links:row===notice?[decision,{...decision,kind:"official",title:"Commissioner",href:"/officials/commissioner-test"}]:[]}]]);
  }},
  "@/lib/feed/comments":{getStoredComments:empty},
  "@/lib/server/civic-brief":{getCivicBrief:async()=>null},
  "@/lib/feed/posts":{getFeedPostPreviews:empty},
  "@/lib/polls/store":{getFeedPollPreviews:empty},
  "@/lib/petitions/store":{getFeedPetitionPreviews:empty},
  "@/lib/debates/store":{getFeedDebatePreviews:empty},
  "@/lib/media/store":{getFeedMediaPreviews:empty},
  "@/lib/community/events":{getFeedEventPreviews:empty},
};
const load=Module._load,clock=Date.now,info=console.info;
console.info=(...args)=>{if(!String(args[0]).startsWith("[feed] ")) info(...args)};
Module._load=function(name,...args){
  if (name.endsWith(".module.css")) return {};
  return Object.hasOwn(mocks,name)?mocks[name]:load.call(this,name,...args);
};
Date.now=()=>Date.parse("2026-12-21T03:00:00Z");

async function html(component){
  const stream=await renderToReadableStream(await component);
  await stream.allReady;
  const result=(await new Response(stream).text()).replaceAll("<!-- -->","").replaceAll("&amp;","&");
  assert.ok(!result.includes("Private source excerpt"));
  return result;
}

async function main(){
  const news=require("../app/news/page.tsx").default;
  const story=require("../app/news/[storyId]/page.tsx").default;
  const {LocalBrief}=require("../components/domain/local-brief.tsx");
  const {NavLinks,CommunityMenu,AccountMenu}=require("../components/ui/nav-links.tsx");
  const feedPage=require("../app/feed/page.tsx").default;
  const feed=(params={})=>html(feedPage({searchParams:Promise.resolve(params)}));
  const index=(params={})=>html(news({searchParams:Promise.resolve(params)}));
  const article=(item,id=county)=>html(story({params:Promise.resolve({storyId:headlineId(item)}),searchParams:Promise.resolve({communityId:id})}));
  const home=id=>html(createElement(LocalBrief,{communityId:id,communityName:id}));
  const carson=await index();
  assert.ok(carson.includes(carsonCenter.storyHref) && carson.includes(carsonCenter.discussionHref) && carson.includes(carsonCenter.debateHref));
  assert.ok(!carson.includes(change.title));
  const original=await article(reviewedStory,"carson-city");
  assert.ok(original.includes(carsonCenter.primaryUrl) && original.includes("/news?communityId=carson-city"));
  assert.ok((await home("carson-city")).includes(carsonCenter.storyHref));
  assert.ok(!(await index({communityId:"reno"})).includes("data-local-story"));
  assert.ok(!(await home("reno")).includes(change.title));
  assert.ok((await home(county)).includes(address));
  const local=await index({communityId:county});
  for(const key of [change.sourceUrl,address,"This Is Reno · Local reporting","Washoe Life · Official release"]) assert.ok(local.includes(key),key);
  for(const key of [carsonCenter.storyHref,interpretation.summary,prompt.question]) assert.ok(!local.includes(key),key);
  const decision=await article(notice);
  assert.ok(decision.includes("Reported decision") && decision.includes("/events/meeting-local-test?communityId="+county) && decision.includes(notice.sourceUrl));
  assert.ok(decision.includes("/officials/commissioner-test?communityId="+county));
  assert.ok(!decision.includes(notice.sourceUrl+"?communityId="));
  assert.ok(!(await article(change)).includes("Reported decision"));
  await assert.rejects(()=>article(change,"carson-city"),/not found/);
  await assert.rejects(()=>article(reviewedStory),/not found/);
  query=new URLSearchParams({communityId:county});
  assert.ok((await html(createElement(NavLinks))).includes("/debates?communityId="+county));
  assert.ok((await html(createElement(CommunityMenu,{places:[{id:county,name:"Washoe County"}],defaultId:county}))).includes("/news?communityId="+county));
  assert.ok((await html(createElement(AccountMenu,{member:null}))).includes("/news?communityId="+county));
  assert.ok((await feed()).includes(carsonCenter.storyHref));
  assert.ok((await feed({community:"Carson City",type:"media"})).includes(carsonCenter.storyHref));
  assert.ok(!(await feed({community:"Reno",type:"media"})).includes("data-local-story"));
  const countyFeed=await feed({communityId:county,type:"news"});
  assert.ok(countyFeed.includes(address) && !countyFeed.includes(carsonCenter.storyHref));
  assert.ok((await feed({community:"Washoe County",type:"media"})).includes(address));
  viewer={id:"member",primaryCommunityId:county,jurisdictionName:"Washoe County, NV"};
  assert.ok((await feed()).includes(address));
  assert.ok((await index()).includes(change.title));
  approved=true;
  const summary=await article(change);
  for(const key of [interpretation.summary,interpretation.impact,"AI-assisted","/accountability?view=timeline&communityId="+county,
    "/events?communityId="+county+"&source=official"]) assert.ok(summary.includes(key),key);
  assert.ok(!summary.includes(prompt.question));
  assert.ok((await index({q:"approved impact"})).includes(change.title));
  approved=false;
  discussion=true;
  const text=await article(change);
  assert.ok(text.includes(prompt.discussionHref) && text.includes(prompt.debateHref) && !text.includes(interpretation.summary));
  console.log("Public news editions, source labels, records, home links, approved interpretations and debate isolation passed.");
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{Module._load=load;Date.now=clock;console.info=info});
