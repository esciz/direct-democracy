import assert from "node:assert/strict";
import {collectPlan,combineSources} from "../lib/meeting-watch/combine";
import {boardSchema,boardMeeting,collectBoard} from "../lib/meeting-watch/legistar-board";
import {legistarFeeds,legistarFeedRows} from "../lib/meeting-watch/legistar-calendar";
import {beforeStart,localMinute,prepare,mergeEdition} from "../lib/meeting-watch/edition";
import {watchRegion,watches} from "../lib/meeting-watch/registry";
import {watchView} from "../lib/meeting-watch/read";
import {plans} from "../lib/meeting-watch/plans";
import {tourismCalendar} from "../lib/meeting-watch/nevada-notices";
import type {WatchMeeting,Observation} from "../lib/meeting-watch/types";
import trials from "../data/seed/meeting-watch-trials.json";

const example=boardSchema.parse({name:"Example City",body:"City Council",state:"WI",id:"example-wi",
  timeZone:"America/Chicago",calendar:"https://example.legistar.com/Calendar.aspx",
  departmentId:"37001",departmentGuid:"11223344-5566-4789-8333-123456789ABC"});
const now=Date.parse("2027-01-13T00:25:00Z");
const [url]=legistarFeeds(example,"2027-01-05","2027-03-13");
const base=new URL(example.calendar).origin;
const enc=(s:string)=>s.replaceAll("&","&amp;");
const gateway=base+"/Gateway.aspx?M=DD&From=RSS&ID="+example.departmentId+"&GUID="+example.departmentGuid+"&Mode1=DDC&Mode2=2027";
const guid="22223344-5566-4789-8333-123456789ABC";
const header='<rss version="2.0"><channel><link>'+enc(gateway)+'</link><generator>Legistar</generator>'+
  '<atom:link href="'+enc(url)+'" rel="self" type="application/atom+xml" />';
const item='<item><title>City Council - 1/12/2027 - 6:30 PM</title><link>'+
  enc(base+"/Gateway.aspx?M=MD&From=RSS&ID=17777&GUID="+guid)+'</link><guid isPermaLink="false">'+
  guid+'-2026-12-21-00-00-00</guid><category>City Council</category></item>';
const deferral=item.replace("1/12/2027 - 6:30 PM","1/2/2027 (DEFERRED)").replace("17777","15555");
const feed=header+item+deferral+'</channel></rss>';
const detail='<title>Example City - Meeting of City Council on 1/12/2027 at 6:30 PM</title>'+
  '<link href="Feed.ashx?M=CalendarDetail&amp;ID=17777&amp;GUID='+guid+'&amp;Title=test" />'+
  '<span id="ctl00_ContentPlaceHolder1_lblDate">1/12/2027</span>'+
  '<span id="ctl00_ContentPlaceHolder1_lblTime"><font>6:30 PM</font></span>';
const ics=["BEGIN:VCALENDAR","METHOD:PUBLISH","BEGIN:VEVENT","DTSTART:20270112T183000","SUMMARY:City Council","END:VEVENT","END:VCALENDAR"].join("\r\n");
const parsed=legistarFeedRows(example,url,feed,"2027-01-05");
assert.equal(parsed.partial,false);
assert.equal(parsed.rows.length,1);
assert.equal(legistarFeedRows(example,url,feed,"2027-01-01").partial,true);
const key=parsed.rows[0];
const row=boardMeeting(example,key,detail,ics);
assert.equal(localMinute(now,example.timeZone),"2027-01-12T18:25");
assert.ok(beforeStart(row,now,example.timeZone));
assert.ok(!beforeStart(row,now,"America/New_York"));
assert.equal(localMinute(Date.parse("2027-03-14T07:00:00Z"),"America/New_York"),"2027-03-14T03:00");
assert.equal(localMinute(Date.parse("2027-03-14T10:00:00Z"),"America/Phoenix"),"2027-03-14T03:00");
assert.equal(boardMeeting(example,key,detail,ics.replace("PUBLISH","CANCEL")).status,"cancelled");
for(const page of [detail.replace("17777","17778"),detail.replace("6:30 PM","7:30 PM"),detail.replace("Example City","Other City")])
  assert.throws(()=>boardMeeting(example,key,page,ics));
for(const bad of [ics.replace("183000","190000"),ics.replace("City Council","Parks Board"),ics.replace("DTSTART","RRULE:FREQ=DAILY\nDTSTART")])
  assert.throws(()=>boardMeeting(example,key,detail,bad));
for(const calendar of ["http://example.legistar.com/Calendar.aspx","https://127.0.0.1/Calendar.aspx","https://example.legistar.com.evil.example/Calendar.aspx"])
  assert.throws(()=>boardSchema.parse({...example,calendar}));
assert.throws(()=>boardSchema.parse({...example,timeZone:"America/Unknown"}));
for(const t of trials){boardSchema.parse(t);const active=watchRegion(t.id);if(active)assert.equal(active.calendar,t.calendar);}
for(const w of watches){assert.ok(plans[w.id].length);assert.ok(w.channels.length);}
const first:WatchMeeting={id:"carson-nevada-1163-1234",body:"Carson City Culture & Tourism Authority",url:tourismCalendar,
  status:"listed",time:"16:00",day:"2027-01-11",items:[]};
const notice="https://notice.nv.gov/API/SelectNotices?id=1163";
const source=(url:string,...meetings:WatchMeeting[]):Observation=>({sources:[url],partial:false,meetings});
const state=source(notice,first);
const dup={...first,id:"carson-tourism-"+first.day};
const agency=source(tourismCalendar,dup);
const promote=combineSources([state,agency]);
assert.deepEqual(promote.meetings,[first]);
assert.equal(promote.partial,false);
assert.equal(combineSources([state,source(tourismCalendar,{...dup,status:"cancelled"})]).meetings[0].status,"cancelled");
const conflict=combineSources([state,source(tourismCalendar,{...dup,time:"15:30"})]);
assert.ok(conflict.partial&&!conflict.meetings.length);
assert.equal(combineSources([source(notice,first,{...first,id:first.id+"5",time:"18:00"})]).meetings.length,2);
const at=Date.parse("2026-12-21T19:30:00Z"),city=watchRegion("carson-city")!;
assert.throws(()=>prepare(city,source(tourismCalendar,first),at));
async function test(){
  const checked=await collectBoard(example,now,async u=>{
    if(u===url)return feed;
    if(u===key.detail)return detail;
    if(u===key.ical)return ics;
    throw Error("Unexpected request");
  });
  assert.deepEqual(checked.observation.meetings,[row]);
  assert.equal(checked.observation.partial,false);
  const gap=await collectBoard(example,now,async u=>u===url?feed:"");
  assert.ok(gap.observation.partial&&!gap.observation.meetings.length);
  const {observation}=await collectPlan([{name:"primary",collect:async()=>{throw Error("offline");}},
    {name:"state",collect:async()=>state}],at);
  const edition=mergeEdition(null,prepare(city,observation,at),city,at);
  const view=watchView(city,edition,at);
  assert.equal(view.current.length,1);
  assert.equal(view.partial,true);
  assert.ok(view.saved.every(m=>m.meeting.day!==first.day));
  assert.equal(view.current[0].id,first.id);
  const stopped=mergeEdition(edition,prepare(city,source(notice,{...first,status:"cancelled"}),at+1),city,at+1);
  const later=at+15*86400_000;
  const fallback=mergeEdition(stopped,prepare(city,agency,later),city,later);
  assert.ok(fallback.partial);
  const after=watchView(city,fallback,later);
  assert.equal(after.current.length,0);
  assert.equal(after.saved.find(m=>m.meeting.day===first.day)?.meeting.status,"cancelled");
  const restored=mergeEdition(fallback,prepare(city,state,later+1),city,later+1);
  assert.equal(watchView(city,restored,later+1).current[0].change,"restored");
  console.log("National calendar checks passed for source isolation, fallbacks, conflicts, deferrals, time zones and trials.");
}
test().catch(e=>{console.error(e);process.exitCode=1;});
