// Exercise the review page, server action and public projection against an
// isolated ledger. No sessions, persistent storage or outbound connections.
const assert=require("node:assert/strict");
const Module=require("node:module");
const {renderToStaticMarkup}=require("react-dom/server");
const {newsQueue}=require("../lib/news/queue.ts");
const {emptyLedger,publishedRows}=require("../lib/news/review.ts");
const now=Date.parse("2026-12-21T03:00:00Z");
const item={title:"Carson City considers a housing proposal",sourceUrl:"https://www.carsonnow.org/12/20/2026/housing-proposal",
  category:"Development",publishedAt:"2026-12-20T20:00:00Z"};
const edition={checkedAt:"2026-12-21T02:30:00Z",sources:["https://www.carsonnow.org/feed"],stories:[item]};
const ledger=emptyLedger();
let allowed=false,preview=false,durable=true;
const admin=async permission=>{
  assert.equal(permission,"review.approve");
  if(!allowed) throw Error("denied");
  return {id:"private-admin-id"};
};
const storage={readCollection:async()=>ledger,changeCollection:async(_key,_init,fn)=>fn(ledger)};
const mocks={
  "server-only":{},
  "next/navigation":{redirect:path=>{throw Error(path)},notFound:()=>{throw Error("denied")}},
  "next/cache":{revalidatePath:()=>{}},
  "@/lib/admin/permissions":{requireAdminPage:admin,requireAdminSession:admin},
  "@/lib/admin-preview/context":{getActivePreviewContext:async()=>preview},
  "../record-sources/access":{requirePrivateReviewer:async()=>{if(!durable) throw Error("denied")}},
  "@/lib/news/read-edition":{readEdition:async()=>edition},
  "@/lib/participation/storage":storage,
  "../participation/storage":storage,
};
const load=Module._load, clock=Date.now;
Module._load=function(name,...args){return Object.hasOwn(mocks,name)?mocks[name]:load.call(this,name,...args)};
Date.now=()=>now;

async function main(){
  const review=require("../app/admin/news-review/page.tsx").default;
  const {reviewNews}=require("../app/admin/news-review/actions.ts");
  const {publishedQuestions}=require("../lib/news/public.ts");
  const render=async(view)=>renderToStaticMarkup(await review({searchParams:Promise.resolve({view})}));
  const queue=await newsQueue(edition,ledger,now);
  const lead=queue.find(row=>row.status==="suggested");
  assert.equal(lead.item.sourceUrl,item.sourceUrl);
  const form=new FormData();
  for(const [k,v] of Object.entries({id:lead.id,version:lead.version,decision:"published",confirm:"yes",...lead.lead.draft})) form.set(k,v);
  for (const state of [[false,false,true],[true,true,true],[true,false,false]]) {
    [allowed,preview,durable]=state;
    await assert.rejects(()=>render(),/denied/);
    await assert.rejects(()=>reviewNews(form),/denied/);
    assert.deepEqual(ledger.reviews,[]);
  }
  allowed=durable=true;preview=false;
  assert.equal((await publishedQuestions("carson-city")).length,1);
  const page=await render();
  assert.ok(page.includes("Review a draft question") && page.includes("Publish reviewed question"));
  assert.ok(page.includes("Carson City considers a housing proposal"));
  assert.ok(!page.includes("private-admin-id"));
  await assert.rejects(()=>reviewNews(form),/view=published&result=saved/);
  const [published]=publishedRows(ledger);
  assert.equal(published.question,lead.lead.draft.question);
  assert.ok((await render("published")).includes("Confirm withdrawal"));
  assert.equal((await publishedQuestions("carson-city")).length,2);
  assert.deepEqual(await publishedQuestions("reno"),[]);
  await assert.rejects(()=>reviewNews(form),/result=error/);
  assert.equal(ledger.reviews.length,1);
  form.set("decision","withdrawn");
  form.set("version",(await newsQueue(edition,ledger,now)).find(row=>row.id===lead.id).version);
  await assert.rejects(()=>reviewNews(form),/view=withdrawn&result=saved/);
  assert.equal((await publishedQuestions("carson-city")).length,1);
  assert.ok((await render("withdrawn")).includes("Withdrawn from"));
  console.log("Private news queue, reviewer guards, source recheck and public withdrawal passed.");
}
main().finally(()=>{Module._load=load;Date.now=clock}).catch(e=>{console.error(e);process.exitCode=1});
