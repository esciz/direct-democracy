// In-memory publication, reader and watchlist projections. Never fetch or write.
const assert=require("node:assert/strict"), Module=require("node:module");
const {renderToReadableStream}=require("react-dom/server");
const {requireRegion}=require("../lib/news/regions.ts");
const {topics,topicById,topicHref}=require("../lib/issue-tracker/topics.ts");
const {headlineId}=require("../lib/news/screen.ts");
const {financialRecords}=require("../lib/issue-tracker/finance.ts");
const region=requireRegion("washoe-county"),topic=topicById("washoe-surveillance");
const date="2026-12-18T01:00:00Z",now=Date.parse(date);
const item={title:"Washoe County extends Axon contract",publishedAt:date,category:"Government",
  sourceUrl:"https://thisisreno.com/2026/12/axon-contract/",excerpt:"PRIVATE TEXT"};
const news={region,liveUrls:new Set([item.sourceUrl]),items:[item],edition:{checkedAt:date,sources:region.sources.map(s=>s.url)},questions:new Map(),interpretations:new Map()};
const meeting={kind:"upcoming",id:"123",title:"Consider the Axon contract",detail:"Listed for consideration",day:"2026-12-22",
  href:"/events/123?communityId=washoe-county",sourceUrl:"https://example.org/meeting"};
const meetings={agendasAvailable:true,votesAvailable:true,available:true,items:[meeting]};
const archive={communityId:region.communityId,stories:[item]};
const viewer={available:true,canFollow:false,follows:{}};
const mocks={"server-only":{},"next/navigation":{notFound:()=>{throw Error("404")},redirect:s=>{throw Error("redirect "+s)}},
  "../news/read-edition":{readLocalNews:async()=>news},
  "./meetings":{meetingRecords:async()=>meetings},
  "@/lib/issue-tracker/actions":{updateTracker:()=>{throw Error("unexpected action")}},
  "@/lib/issue-tracker/follows":{trackerViewer:async()=>viewer},
  "@vercel/blob":{get:async()=>null}};
const load=Module._load;
Module._load=function(name,...args){
  if(name.endsWith(".module.css"))return {};
  return Object.hasOwn(mocks,name)?mocks[name]:load.call(this,name,...args);
};
const {assembleTimeline,getTimeline,unreadEvents}=require("../lib/issue-tracker/timeline.ts");
const detail=require("../app/issues/tracker/[id]/page.tsx").default;
const watch=require("../components/domain/issue-watch.tsx").IssueWatch;
const index=require("../app/issues/tracker/page.tsx").default;
async function html(component) {
  const stream=await renderToReadableStream(await component);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->","").replaceAll("&amp;","&");
}
const render=(id=topic.id,params={})=>html(detail({params:Promise.resolve({id}),searchParams:Promise.resolve({communityId:region.communityId,...params})}));
async function test(){
  assert.equal(new Set(topics.map(t=>t.id)).size,topics.length);
  for(const t of topics){
    assert.match(t.id,/^[a-z0-9-]+$/);assert.ok(requireRegion(t.communityId));assert.ok(t.terms.length);
  }
  const finance=financialRecords(topic);
  const build=(local=news,sources=meetings)=>assembleTimeline(topic,local,archive,finance,sources,now);
  const original=build(),seen=original.events.map(e=>e.token);
  assert.equal(original.events[0].kind,"upcoming");
  assert.equal(original.events.filter(e=>e.kind==="news").length,1);
  assert.equal(original.events.find(e=>e.kind==="news").day,"2026-12-17");
  assert.ok(original.events.some(e=>e.kind==="decision"&&e.day==="2026-12-15"&&e.cents===undefined));
  assert.ok(original.events.some(e=>e.kind==="payment"&&e.status==="conflict"));
  assert.doesNotMatch(JSON.stringify(original),/PRIVATE TEXT/);
  assert.equal(build({...news,edition:{...news.edition,checkedAt:"2026-12-18T01:10:00Z"}}).version,original.version);
  assert.equal(unreadEvents(build(news,{...meetings,items:[{...meeting,kind:"agenda",detail:"Past meeting"}]}),seen).length,0);
  assert.equal(unreadEvents(build({...news,items:[{...item,title:"Correction on Washoe County’s Axon contract"}]}),seen).length,1);
  assert.equal(unreadEvents(build(news,{...meetings,items:[{...meeting,day:"2026-12-23"}]}),seen).length,1);
  assert.equal(build(null,null).events.find(e=>e.kind==="news").href,undefined);
  assert.ok(build(null,null).warnings.length);
  const city=topicById("carson-data-centers");
  assert.ok(!assembleTimeline(city,news,archive,financialRecords(city),null,now).events.some(e=>e.kind==="news"||e.kind==="payment"));
  const funding=financialRecords(topicById("carson-sheriff-events")).cases[0].events;
  assert.ok(funding.some(e=>e.kind==="contribution" && e.day===null));
  const guest=await render();assert.match(guest,/Sign in to follow/);assert.ok(!guest.includes("PRIVATE TEXT"));
  assert.match(guest,/Records differ/);assert.ok(!guest.includes("name=\"version\""));
  assert.ok((await render(topic.id,{show:"spending"})).includes('data-kind="invoice"'));
  await assert.rejects(()=>render("invalid"),/404/);
  await assert.rejects(()=>render(topic.id,{communityId:"carson-city"}),/redirect .*communityId=washoe-county/);
  viewer.canFollow=true;
  assert.match(await render(),/Follow issue/);
  viewer.follows[topic.id]=(await getTimeline(topic)).events.map(e=>e.token);
  assert.match(await render(),/Unfollow/);assert.doesNotMatch(await render(),/Mark all as read/);
  news.questions.set(item.sourceUrl,{communityId:region.communityId,sourceUrl:item.sourceUrl,slug:headlineId(item),approvedAt:date,
    question:"Should the county require oversight?",context:"Verified public context",discussionHref:"/discussions?topic=test",debateHref:"/debates?from=test"});
  const changed=await render();
  assert.match(changed,/Mark all as read/);assert.match(changed,/1 new or revised/);
  assert.match(changed,/Verified public context/);assert.match(changed,/Video debate/);
  assert.ok((await html(watch())).includes(topicHref(topic)+"&show=new#timeline"));
  const following=await html(index({searchParams:Promise.resolve({view:"following"})}));
  assert.ok(following.includes(topic.title)&&!following.includes(city.title));
  // A stale approved snapshot cannot override a corrected archived headline.
  const conflict=build({...news,liveUrls:new Set(),items:[{...item,title:"Earlier Axon headline"}]});
  assert.ok(!conflict.events.some(e=>e.kind==="debate"));
  assert.equal(conflict.events.find(e=>e.kind==="news").title,item.title);
  news.questions.clear();
  assert.doesNotMatch(await render(),/Verified public context|Mark all as read/);
  viewer.available=false;
  assert.match(await render(),/Watchlist unavailable/);
  // Exercise the real edition reader with same-URL corrections in memory.
  const clock=Date.now;
  const env=process.env.VERCEL_ENV;
  try{
    Date.now=()=>now;process.env.VERCEL_ENV="production";
    mocks["./public"]={publishedNews:async()=>({questions:[{...item,question:"Older approved question?"}],
      summaries:[{item,interpretation:{summary:"Older approved summary"}}]})};
    const {readLocalNews}=require("../lib/news/read-edition.ts");
    for(const title of [item.title,"Washoe County correction"]){
      const body=JSON.stringify({...news.edition,stories:[{...item,title}]});
      mocks["@vercel/blob"].get=async()=>({statusCode:200,stream:new Response(body).body,blob:{size:body.length}});
      const result=await readLocalNews(region.communityId);
      assert.equal(result.items[0].title,title);
      assert.equal(result.questions.has(item.sourceUrl),title===item.title);
      assert.equal(result.interpretations.has(item.sourceUrl),title===item.title);
    }
  } finally {
    Date.now=clock;
    if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env;
  }
  console.log("Issue timelines passed for source scope, dates, correction detection, private follows, read state, debate approval and withdrawal.");
}
test().catch(e=>{console.error(e.message.slice(0,205),e.stack.split("\n").filter(l=>l.includes("test-issue-tracker.cjs:")).slice(-1));process.exitCode=1;});
