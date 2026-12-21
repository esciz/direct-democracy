import assert from "node:assert/strict";
import {boardSource,launchCandidates,requireProof,trialSummaries} from "../lib/meeting-watch/onboarding";
import {authorized,due} from "../lib/meeting-watch/scheduler";
import {appendRun,boards,boardKey,coverage,minutes,sampleBoard,trialResult,type Run} from "../lib/meeting-watch/reliability";
import {readAttempt} from "../lib/meeting-watch/edition";
import {watchRegion} from "../lib/meeting-watch/registry";
import {schoolPacketId,schoolPacketIndex,packetViewer} from "../lib/meeting-watch/school-packet-policy";
import {schoolBoard} from "../lib/meeting-watch/carson-policy";
import {washoeGrantFeed,washoeNoticeFeed,body} from "../lib/meeting-watch/washoe-policy";

const now=Date.parse("2026-12-21T20:00:00Z");
const iso=(ago:number)=>new Date(now-ago*minutes).toISOString();
const b=boards[0],key=boardKey(b);
const live={...b,channels:[{}]};
const slot={slot:"a".repeat(64),local:"2027-01-15T18:00"};
const check=(ago:number,trigger:Run["trigger"]="github-schedule"):Run=>({
  trigger,at:iso(ago),verified:[{id:b.id,checkedAt:iso(ago),sources:3,partial:false,upcoming:1}],
  trials:trigger==="push"||trigger==="manual"?[]:[{id:b.id,key,checkedAt:iso(ago),complete:true,future:[slot]}]
});
const good=[check(1,"vercel-cron"),check(61,"github-catchup"),check(121)];
const pass=(rows:Run[])=>trialResult(b,rows,now).ready;
assert.ok(pass(good));
assert.ok(pass([check(0,"manual"),check(0,"push"),...good]));
for(const rows of [[],[check(0,"push"),check(60),check(120)],[check(0),check(25),check(44)],
  [check(90),check(150),check(210)],[check(0),check(90),check(150)],[check(-2),check(60),check(120)]])assert.ok(!pass(rows));
for(const update of [{complete:false},{future:[]},{key:"b".repeat(64)},{future:[{...slot,local:"2026-12-01T00:00"}]},
  {future:[{...slot,slot:"b".repeat(64)}]}]){
  const rows=structuredClone(good);
  Object.assign(rows[1].trials[0],update);
  assert.ok(!pass(rows));
}
assert.ok(!pass([{...check(0),trials:[]},...good]));
assert.equal(appendRun(good,good[0],now).length,3);
assert.throws(()=>appendRun(good,{...good[0],trigger:"manual"},now));
assert.throws(()=>appendRun(good,check(31),now));
assert.throws(()=>appendRun(good,{...good[0],trials:[...good[0].trials,...good[0].trials]},now));
assert.equal(coverage(b.id,good,now).status,"on time");
assert.equal(coverage(b.id,[check(0,"push")],now).status,"unverified");
assert.equal(coverage(b.id,[check(0,"manual"),check(93)],now).status,"overdue");
assert.equal(coverage(b.id,[{...check(0),verified:[]},...good],now).status,"failed");
assert.ok(!due(good,[b.id],now));
assert.ok(due(good,[b.id,"other"],now));
assert.ok(due([check(0,"manual")],[b.id],now));
assert.ok(due([check(55)],[b.id],now));
const token="x".repeat(64);
assert.ok(authorized("Bearer "+token,token,"production"));
assert.ok(!authorized("Bearer "+token,undefined,"production"));
assert.ok(!authorized("Bearer "+token,token,"preview"));
assert.ok(!authorized("Bearer "+token,"y".repeat(64),"production"));
assert.ok(!authorized(null,token,"production"));

const plans={[b.id]:[boardSource(b.id)]};
const candidates=launchCandidates([b.id],[live],plans);
const report={asOf:iso(0),trials:trialSummaries([],good,now)};
requireProof(candidates,report,now);
assert.throws(()=>requireProof(candidates,report,now,true));
assert.throws(()=>requireProof(candidates,{...report,asOf:iso(6)},now));
assert.throws(()=>requireProof(candidates,{...report,trials:[]},now));
assert.throws(()=>requireProof(candidates,{...report,trials:trialSummaries([],[],now)},now));
assert.throws(()=>requireProof([{...b,departmentId:"919191"}],report,now));
assert.throws(()=>launchCandidates(["no-board"],[],{}));
assert.throws(()=>launchCandidates([],[live],{}));
assert.throws(()=>launchCandidates([],[{...live,timeZone:"America/Phoenix"}],plans));
assert.throws(()=>launchCandidates([],[live],{[b.id]:[boardSource(boards[1].id)]}));
requireProof(candidates,{asOf:iso(0),trials:trialSummaries([live],[],now)},now,true);
assert.deepEqual(launchCandidates(["carson-city","washoe-county"],[],{}),[]);

const city=watchRegion("carson-city")!,county=watchRegion("washoe-county")!;
const file="F".repeat(30),day="2027-01-12";
const doc={day,time:"18:00",body:schoolBoard,id:schoolPacketId(day,file),url:schoolPacketIndex,
  agendaUrl:packetViewer(file),status:"listed",items:[]};
const packet={region:city.id,meetings:[doc],partial:true,checkedAt:iso(0),sources:[schoolPacketIndex]};
readAttempt(packet,city,now);
assert.throws(()=>readAttempt({...packet,sources:[city.calendar]},city,now));
const notice={...packet,region:county.id,sources:[washoeNoticeFeed],
  meetings:[{day,time:"10:00",body,id:"washoe-nevada-1471-122",url:washoeNoticeFeed,status:"listed",items:[]}]};
readAttempt(notice,county,now);
assert.throws(()=>readAttempt({...notice,sources:[washoeGrantFeed]},county,now));
async function test(){
  const missing=await sampleBoard(b,now,async()=>{throw Error("offline");});
  assert.equal(missing.complete,false);
  const result=await sampleBoard(b,now,async()=>({board:b,annual:["annual"],discovered:1,
    rejected:{unverified:0,conflicts:0,overLimit:0,feeds:0},observation:{partial:false,sources:["annual","detail"],
      meetings:[{id:"event",body:b.body,day,time:"12:30",status:"cancelled",items:[],url:"detail"}]}}));
  assert.ok(result.complete&&!result.future.length);
  console.log("Calendar launch, schedule history, evidence binding, scope, cancellations and access checks passed.");
}
test().catch(e=>{console.error(e);process.exitCode=1;});
