import assert from "node:assert/strict";
import { feeds,reviewedStory,type Edition,type Headline } from "../../lib/news/coverage";
import { headlineId,screen } from "../../lib/news/screen";
import { decide,emptyLedger,publishedRows,version,type Research } from "../../lib/news/review";

const now=Date.parse("2026-12-21T03:00:00Z");
const item:Headline={...reviewedStory,title:"Carson City considers a housing proposal",sourceUrl:"https://www.carsonnow.org/12/20/2026/housing-proposal"};
const edition:Edition={sources:[...feeds],checkedAt:"2026-12-21T02:00:00Z",stories:[item,reviewedStory]};
const evidence:Research={links:[],agendasAvailable:true,accountabilityAvailable:true};
const ledger=emptyLedger();
const actor="admin-only";
const changed:Research={...evidence,links:[{kind:"agenda",title:"Consider housing proposal",href:"/events/example",sourceUrl:"https://example.org/agenda",detail:"Hearing"}]};
const lead=screen(item);
assert.ok(lead.suggested);
assert.ok(!screen(reviewedStory).suggested);
const routine={...item,title:"Carson City road report for next week"};
assert.ok(!screen(routine).suggested);
assert.ok(screen(routine,changed.links).suggested);
assert.equal(screen(routine,[{...changed.links[0],kind:"official"}]).suggested,false);
assert.ok(screen(item,changed.links).priority>lead.priority);
for (const title of ["New data center proposed","Utility rate increase","Public hearing on ordinance","City considers cutting taxes"]) {
  const angle=screen({...item,title});
  assert.ok(angle.suggested && angle.draft.question.length<=140 && angle.draft.sideA.length<=48 && angle.draft.sideB.length<=48);
}

function form(overrides:Record<string,string>={}) {
  const data=new FormData();
  for (const [key,value] of Object.entries({...lead.draft,id:headlineId(item),version:version(item,evidence,ledger.reviews[0]),
    decision:"published",confirm:"yes",...overrides})) data.set(key,value);
  return data;
}
const original=form();
for (const bad of [{confirm:"no"},{id:"unsafe"},{id:headlineId(reviewedStory)},{question:"x"},
    {context:"<i>Do not publish markup</i>"},{question:"What is happening with https://example.org?"},
    {sideA:"a".repeat(49)},{sideB:lead.draft.sideA},{decision:"withdrawn"},{decision:"other"}] as Record<string,string>[]) {
  assert.throws(()=>decide(ledger,edition,evidence,form(bad),actor,now));
}
assert.throws(()=>decide(ledger,edition,evidence,form(),"",now));
assert.throws(()=>decide(ledger,edition,changed,form(),actor,now));
assert.throws(()=>decide(ledger,edition,evidence,form(),actor,now+5*3600_000));
assert.throws(()=>decide(ledger,{...edition,stories:[{...item,title:"Changed headline"}]},evidence,form(),actor,now));
assert.throws(()=>decide(ledger,null,evidence,form(),actor,now));
assert.equal(ledger.reviews.length,0);
decide(ledger,edition,evidence,form({decision:"skipped"}),actor,now);
assert.deepEqual(publishedRows(ledger),[]);
assert.throws(()=>decide(ledger,edition,evidence,original,actor,now));
const publish=form({question:"Should Carson City expand housing near transit?",sourceUrl:"https://example.org",topicId:"client-id"});
decide(ledger,edition,evidence,publish,actor,now);
assert.throws(()=>decide(ledger,edition,evidence,publish,actor,now));
const [approved]=publishedRows(ledger);
assert.equal(approved.question,publish.get("question"));
assert.equal(approved.sourceUrl,item.sourceUrl);
assert.match(approved.topicId,/^[a-f0-9-]{36}$/);
assert.ok(!JSON.stringify(approved).includes(actor));
assert.ok(approved.discussionHref.includes(approved.topicId));
assert.equal(approved.slug,headlineId(item));
assert.throws(()=>decide(ledger,null,evidence,form({decision:"withdrawn",confirm:"no"}),actor,now));
decide(ledger,null,evidence,form({decision:"withdrawn"}),actor,now);
assert.deepEqual(publishedRows(ledger),[]);
assert.throws(()=>decide(ledger,edition,evidence,form(),actor,now));
assert.equal(ledger.reviews[0].history.length,3);
console.log("News screening, source revisions, private decisions, permission-independent validation and withdrawal passed.");
