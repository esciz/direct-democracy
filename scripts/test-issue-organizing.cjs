// Keep membership records, alert receipts, and private text in memory.
const assert=require("node:assert/strict"),Module=require("node:module");
const {renderToReadableStream}=require("react-dom/server");
const {topicById,topicHref,topics}=require("../lib/issue-tracker/topics.ts");
const {actionPaths,issueDestination}=require("../lib/issue-tracker/organize.ts");
const {agendaToken}=require("../lib/issue-tracker/agenda-token.ts");
const topic=topicById("washoe-surveillance"),other=topicById("carson-data-centers"),path=actionPaths(topic);
const row={kind:"upcoming",title:"Consider Axon contract",day:"2027-01-02",reference:"11",
  sourceUrl:"https://example.org/agenda",href:"/events/meeting-123",detail:"Listed for consideration"};
const token=agendaToken(topic.id,row);
const event={...row,token,sources:[{label:"Agenda source",url:row.sourceUrl}]};
const alice={id:"member-a",accountId:"private-account-a",moderator:false};
let member=null,unavailable=false,records={agendasAvailable:true,items:[row,row]},
    follows={},groupAlerts=[];
const files=new Map();
const group="e8405e9e-d6ec-485c-8147-51d5fb561d9a";
const board={groups:[{id:group,members:[alice.id],author:alice.id,name:"Private organizers",campaigns:[
  {id:"plan",title:"Members plan",issueId:topic.id},{id:"other",title:"Other plan",issueId:other.id},
  {id:"old",title:"Old plan",issueId:topic.id,closedAt:"2026-12-01"}]}],
  topics:[{id:"group",source:topicHref(topic),groups:[group],question:"Private question"},
    {id:"public",source:topicHref(topic),groups:[],question:"Public question"},
    {id:"unrelated",source:topicHref(other),groups:[],question:"Unrelated question"}],replies:[]};
const mocks={"server-only":{},"next/navigation":{notFound:()=>{throw Error("404")},redirect:p=>{throw Error("redirect "+p)}},
  "next/cache":{revalidatePath(){}},
  "@/lib/participation/member":{participationMember:async()=>member},
  "@/lib/participation/storage":{
    async readCollection(key,empty){
      if(unavailable)throw Error("offline");
      if(key==="forum-"+topic.communityId)return board;
      return structuredClone(files.get(key)??empty());
    },
    async changeCollection(key,empty,edit){
      if(unavailable)throw Error("offline");
      const value=structuredClone(files.get(key)??empty());
      const result=edit(value);files.set(key,value);return result;
    }},
  "@/lib/issue-tracker/actions":{updateTracker:()=>{}},
  "@/lib/issue-tracker/timeline":{getTimeline:async()=>({events:records.agendasAvailable?[event]:[],agendasAvailable:records.agendasAvailable})},
  "./meetings":{meetingRecords:async t=>t.id===topic.id?records:{agendasAvailable:true,items:[]}},
  "./follows":{trackerViewer:async()=>({canFollow:!!member,available:true,follows})},
  "@/lib/organizing/inbox":{groupInbox:async()=>({member,alerts:groupAlerts,unread:groupAlerts.length,partial:false})},
  "@/lib/issue-tracker/follows":{trackerViewer:async()=>mocks["./follows"].trackerViewer()},
  "@/components/domain/petition-issues":{IssuePetitions:()=>null}};
const load=Module._load;
Module._load=function(name,...args){
  if(name.endsWith(".module.css"))return {};
  return Object.hasOwn(mocks,name)?mocks[name]:load.call(this,name,...args);
};
const {commentDraft}=require("../lib/issue-tracker/comment-draft.ts");
const {saveCommentDraft:save}=require("../lib/issue-tracker/comment-actions.ts");
const {issueAgendaCount:alerts}=require("../lib/issue-tracker/agenda-alerts.ts");
const {GET}=require("../app/api/group-updates/route.ts");
const page=require("../app/issues/tracker/[id]/organize/page.tsx").default;
async function render(t=topic,c=t.communityId){
  const stream=await renderToReadableStream(await page({params:Promise.resolve({id:t.id}),searchParams:Promise.resolve({communityId:c})}));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("&amp;","&");
}
async function run(){
  for(const t of topics){
    const p=actionPaths(t);
    for(const value of [topicHref(t),p.organize,p.organize+"#comment",p.create,p.petitions]){
      assert.equal(issueDestination(value),value);
      assert.equal(issueDestination(value+"&next=//example.org"),null);
      assert.equal(issueDestination("//example.org"+value),null);
    }
  }
  await assert.rejects(()=>render({id:"unknown"}),/404/);
  await assert.rejects(()=>render(topic,other.communityId),/redirect .*washoe-surveillance/);
  const guest=await render();
  assert.match(guest,/Public question/);
  assert.ok(guest.includes(row.sourceUrl)&&guest.includes(path.groups+"#organize"));
  assert.doesNotMatch(guest,/Private question|Private organizers|Members plan|Save private draft|Unrelated question/);
  assert.equal(await commentDraft(topic),"guest");
  assert.equal((await save(topic.id,token,"save","Unsaved","")).status,"changed");
  assert.equal(files.size,0);
  member=alice;
  const initial=await commentDraft(topic);
  assert.equal(initial.text,"");
  const edit=(version,body,meeting="",id=topic.id)=>save(id,version,"save",body,meeting);
  assert.equal((await edit(initial.version,"x".repeat(4001))).status,"invalid");
  assert.equal((await edit(initial.version,"a\u0000b")).status,"invalid");
  assert.equal((await edit(initial.version,"   ")).status,"invalid");
  assert.equal((await edit(initial.version,"test",token,other.id)).status,"agenda");
  assert.equal((await edit(initial.version,"test","",other.id)).status,"changed");
  assert.equal((await edit(initial.version,"test","","unknown")).status,"invalid");
  const saved=await edit(initial.version,"My confidential remarks",token);
  assert.equal(saved.status,"saved");
  assert.equal((await commentDraft(topic)).meeting,token);
  assert.equal((await edit(initial.version,"stale")).status,"changed");
  const html=await render();
  for(const s of ["Private organizers","Members plan","Private question","My confidential remarks","Save private draft","Plan a campaign"])
    assert.ok(html.includes(s),s);
  assert.doesNotMatch(html,/Old plan|Other plan|Unrelated question|private-account-a|member-a/);
  assert.doesNotMatch(JSON.stringify([...files.entries()]),/private-account-a|member-a/);
  member={...alice,id:"b",accountId:"account-b"};
  assert.equal((await edit(saved.version,"wrong user")).status,"changed");
  assert.equal((await commentDraft(topic)).text,"");
  assert.doesNotMatch(await render(),/confidential|Private organizers|Members plan|Private question/);
  member=alice;board.groups[0].members=[];
  assert.doesNotMatch(await render(),/Private organizers|Members plan|Private question/);
  assert.equal((await alerts()).count,0);
  follows[topic.id]=[];
  assert.deepEqual(await alerts(),{count:1,overlap:0,partial:false});
  groupAlerts=[{item:{id:"issue-agenda-"+token,read:false}}];
  const response=await GET();
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  assert.deepEqual(await response.json(),{agenda:1,agendaPartial:false,overlap:1,unread:1,partial:false});
  assert.equal((await alerts([{item:{...groupAlerts[0].item,read:true}}])).overlap,0);
  follows[topic.id]=[token];
  assert.equal((await alerts()).count,0);
  for(const patch of [{day:"2027-01-05"},{title:"Revised Axon approval"},{reference:"12"},{sourceUrl:row.sourceUrl+"/v2"}]){
    records.items=[{...row,...patch}];
    assert.equal((await alerts()).count,1);
    assert.equal((await edit(saved.version,"test",token)).status,"agenda");
  }
  records.items=[{...row,kind:"agenda"}];
  assert.equal((await alerts()).count,0);
  records={agendasAvailable:false,items:[]};
  assert.deepEqual(await alerts(),{count:0,overlap:0,partial:true});
  const stale=await render();
  assert.match(stale,/This item is no longer confirmed/);
  assert.match(stale,/My confidential remarks/);
  unavailable=true;
  assert.equal(await commentDraft(topic),"unavailable");
  assert.equal((await edit(saved.version,"lost")).status,"unavailable");
  unavailable=false;
  assert.equal((await commentDraft(topic)).text,"My confidential remarks");
  const removed=await save(topic.id,saved.version,"delete","","");
  assert.equal(removed.status,"deleted");
  assert.notEqual(removed.version,initial.version);
  assert.doesNotMatch(JSON.stringify([...files.entries()]),/confidential/);
  assert.equal((await edit(saved.version,"lost")).status,"changed");
  console.log("Issue organizing passed for private worksheets, audience, date revisions, coverage, counts and destinations.");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
