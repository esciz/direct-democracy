// Offline public-source fixtures. Only --live makes network requests.
import assert from "node:assert/strict";
import {collectNevadaNotices,nevadaNoticeSources,tourismCalendar,validNevadaMeeting,validNevadaSource} from "../lib/meeting-watch/nevada-notices";
import {prepare} from "../lib/meeting-watch/edition";
import {watchRegion} from "../lib/meeting-watch/registry";

const now=Date.parse("2026-12-21T20:00:00Z");
const nv=(id:number)=>"https://notice.nv.gov/API/SelectNotices?id="+id;
const tourism=(list:string)=>'<h1>Board Meetings</h1><p>The Carson City Culture and Tourism Authority typically meets the second Monday. '+
  'The meeting is held at 4:00 p.m. at the Community Center.</p><p>Upcoming meetings will be held on the following dates:</p>'+
  '<ul>'+list+'</ul><ul><li>January 9, 2027</li></ul>';
const board=tourism('<li>January 11, 2027</li><li>February 8, 2027</li><li>March 8, 2027</li>');
const base={ID:41,Status:"Scheduled",NoticeType:"Meeting",NoticeTitle:"CC CTA Board Meeting",
  StartDate:"1/11/2027",StartTime:"4:00 PM",PostDate:"12/9/2026",URL:"https://example.invalid/"};
function collect(pages:Record<string,string>) {
  return collectNevadaNotices(now,async url=>{
    assert.ok(validNevadaSource(url));
    if (!Object.hasOwn(pages,url)) throw Error("Missing source");
    return pages[url];
  });
}

async function fixtures() {
  const pages={
    [nv(1163)]:JSON.stringify([base,{...base,ID:42,StartDate:"2/8/2027",Status:"Cancelled"},
      {...base,ID:45,StartDate:"3/8/2027"}]),
    [nv(1320)]:JSON.stringify([{...base,NoticeTitle:"Carson City Board of Supervisors ",StartDate:"12/17/2026",StartTime:"8:30 AM"}]),
    [nv(1501)]:JSON.stringify([{...base,NoticeTitle:"Planning Commission",StartTime:"3:00 PM",Status:"Rescheduled"}]),
    [nv(1490)]:JSON.stringify([{...base,NoticeTitle:"9-1-1 Surcharge Advisory Committee",StartDate:"1/26/2027",StartTime:"12:00 AM"}]),
    [nv(1500)]:JSON.stringify([{...base,NoticeTitle:"CANCELLED Parks and Recreation Commission",StartDate:"2/2/2027",StartTime:"12:30 PM"}]),
    [nv(1830)]:JSON.stringify([{...base,NoticeTitle:"Board of Trustees",StartTime:"TBD"}]),
    [nv(9784)]:"[]",[tourismCalendar]:board,
  };
  const all=await collect(pages);
  assert.equal(all.sources.length,nevadaNoticeSources.length+1);
  assert.equal(all.partial,true); // explicitly cancelled by the state, annual list unchanged
  assert.equal(all.meetings.length,7);
  assert.ok(all.meetings.every(validNevadaMeeting));
  assert.ok(all.sources.every(validNevadaSource));
  assert.ok(!all.meetings.some(m=>m.url===base.URL || m.day==="2026-12-09" || m.day==="2027-01-09"));
  const byId=(key:string)=>all.meetings.find(m=>m.id==="carson-nevada-"+key)!;
  const cta=byId("1163-41");
  assert.equal(cta.url,tourismCalendar);
  assert.equal(cta.time,"16:00");
  assert.equal(byId("1163-42").status,"cancelled");
  assert.equal(byId("1320-41").day,"2026-12-17");
  assert.equal(byId("1501-41").status,"rescheduled");
  assert.equal(byId("1490-41").time,"00:00");
  assert.equal(byId("1500-41").time,"12:30");
  assert.equal(byId("1500-41").status,"cancelled");
  assert.equal(byId("1830-41").time,undefined);
  assert.ok(!validNevadaSource(nv(1471)) && !validNevadaSource(nv(1320)+"&id=1471"));
  assert.ok(!validNevadaMeeting({...cta,id:"carson-nevada-1320-41"}));
  assert.ok(!validNevadaMeeting({...cta,url:nv(1320)}));
  assert.ok(!validNevadaMeeting({...cta,body:"Planning Commission"}));
  assert.ok(!validNevadaMeeting({...cta,agendaUrl:tourismCalendar}));
  assert.ok(!validNevadaMeeting({...cta,items:[{title:"Proposed action"}]}));
  assert.ok(!validNevadaMeeting({...cta,day:"2027-02-29"}));
  assert.ok(!validNevadaMeeting({...cta,time:"29:50"}));
  prepare(watchRegion("carson-city")!,all,now);
  assert.throws(()=>prepare(watchRegion("washoe-county")!,all,now));
  const fallback=await collect({[tourismCalendar]:board});
  assert.equal(fallback.partial,true);
  assert.deepEqual(fallback.meetings.map(m=>[m.id,m.time]),[["carson-tourism-2027-01-11","16:00"],["carson-tourism-2027-02-08","16:00"]]);
  const special=await collect({[tourismCalendar]:tourism("<li>January 11, 2027 at 1:30 PM</li><li>February 8, 2027 – canceled</li>")});
  assert.equal(special.meetings[0].time,"13:30");
  assert.equal(special.meetings[1].status,"cancelled");
  const noTime=await collect({[tourismCalendar]:board.replace("4:00 p.m.","an unspecified hour")});
  assert.equal(noTime.meetings[0].time,undefined);
  const failed=await collect({[nv(1500)]:"<html/>",[nv(1163)]:JSON.stringify([base,{...base,StartTime:"5:00 PM"}]),
    [nv(1320)]:JSON.stringify([base]),[nv(1490)]:"null",[nv(1501)]:"{}",
    [nv(1830)]:JSON.stringify([{...base,NoticeTitle:"School Festival"}]),[tourismCalendar]:tourism("<li>February 31, 2027</li>")});
  assert.equal(failed.meetings.length,0);
  assert.equal(failed.partial,true);
  const conflict=await collect({[nv(1163)]:JSON.stringify([base,{...base,Status:"Cancelled"}]),[tourismCalendar]:board});
  assert.ok(conflict.partial && !conflict.meetings.some(m=>m.day==="2027-01-11"));
  const revised=await collect({[nv(1163)]:JSON.stringify([{...base,ID:51,Status:"Rescheduled",StartDate:"1/12/2027"}]),
    [tourismCalendar]:tourism("<li>January 11, 2027</li>")});
  assert.deepEqual(revised.meetings.map(m=>[m.day,m.status]),[["2027-01-12","rescheduled"]]);
  const malformed=await collect({[nv(1163)]:JSON.stringify([null,{...base,Status:"Proposed"},{...base,StartTime:"25:00 PM"},
    {...base,ID:-1},{...base,StartDate:"2/29/2027"},{...base,NoticeType:"Hearing",NoticeTitle:"CC CTA Public Hearing"}])});
  assert.equal(malformed.meetings.length,0);
  assert.equal(malformed.sources.length,0);
  const clean=await collect({...pages,[nv(1163)]:JSON.stringify([base,{...base,ID:42,StartDate:"2/8/2027"}])});
  assert.equal(clean.partial,false);
  assert.equal(clean.meetings.length,7);
  console.log("Nevada public notice and Tourism Authority checks passed for scoped bodies, times, cancellations, conflicts and independent fallback.");
}
fixtures().then(async()=>{
  if (process.argv.includes("--live")) {
    const result=await collectNevadaNotices();
    assert.ok(result.sources.length && result.meetings.every(validNevadaMeeting));
    console.log({sources:result.sources,partial:result.partial,meetings:result.meetings.map(m=>[m.id,m.day,m.time,m.status])});
  }
}).catch(error=>{console.error(error);process.exitCode=1;});
