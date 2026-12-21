import assert from "node:assert/strict";
import {agendaToken} from "../lib/issue-tracker/agenda-token";
import {projectMeetingRecords} from "../lib/issue-tracker/meetings";
import {topicById} from "../lib/issue-tracker/topics";
import {watchRegion,watchHref} from "../lib/meeting-watch/registry";
import {watchView} from "../lib/meeting-watch/read";
import {overlay} from "../lib/meeting-watch/projection";
import {beforeStart,localMinute,prepare,readAttempt,readEdition,mergeEdition,staleAfter,type Edition} from "../lib/meeting-watch/edition";
import type {WatchMeeting} from "../lib/meeting-watch/types";
import {publisher} from "../lib/meeting-watch/carson-policy";
import {speak,body,prefix} from "../lib/meeting-watch/washoe-policy";
import {projectCampaignRecords} from "../lib/organizing/campaign-records";

const start=Date.parse("2026-12-22T04:00:00Z");
const city=watchRegion("carson-city")!,county=watchRegion("washoe-county")!;
const topic=topicById("carson-data-centers")!,other=topicById("washoe-surveillance")!;
const date="2026-12-23",title="For possible action on the eBay data center proposal";
const bare:WatchMeeting={body:"Board of Supervisors",id:"carson-granicus-event-9001",day:date,
  time:"08:30",status:"listed",url:publisher,items:[]};
const posted:WatchMeeting={...bare,agendaUrl:"https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&event_id=9001",
  items:[{item:"2.A",title},{title:"Public comment about data centers"},{title:"Discussion only on data center approval"}]};
const empty={calendar:[],votes:[],aliases:new Map<string,string>()};
const attempt=(rows:WatchMeeting[],now:number)=>prepare(city,{sources:[publisher],meetings:rows,partial:false},now);
const step=(prior:Edition|null,rows:WatchMeeting[],now:number)=>mergeEdition(prior,attempt(rows,now),city,now);
const project=(edition:Edition,now=start+60000)=>overlay(empty,watchView(city,edition,now),now);
const matches=(data:Edition,now=start+60000)=>projectMeetingRecords(topic,project(data,now),now).items;
const token=(d:Edition)=>agendaToken(topic.id,matches(d)[0]);
const references=watchView(city,null,start);
assert.equal(references.current.length,0);
assert.equal(references.saved.filter(r=>r.meeting.id.startsWith("carson-calendar-")&&r.observedOn==="2026-12-21").length,4);
assert.equal(overlay(empty,references,start).calendar.length,0);
const first=step(null,[bare],start);
assert.equal(first.meetings[0].change,"new");
assert.equal(matches(first).length,0);
assert.equal(projectCampaignRecords(city.id,project(first),start).events[0].href,watchHref(city.id,bare.id));
const next=step(first,[posted],start+1000);
assert.equal(next.meetings[0].change,"posted");
assert.equal(next.meetings[0].firstSeen,first.checkedAt);
assert.equal(matches(next).length,1);
assert.equal(matches(next)[0].href,watchHref(city.id,bare.id));
assert.equal(matches(next)[0].sourceUrl,posted.agendaUrl);
assert.equal(matches(next)[0].kind,"upcoming");
assert.match(matches(next)[0].detail,/08:30 PT/);
assert.equal(projectMeetingRecords(other,project(next),start).items.length,0);
assert.equal(project(next).votes,empty.votes);
assert.equal(project(next).aliases,empty.aliases);
const picked=projectCampaignRecords(city.id,project(next),start).events[0];
const full={...empty,calendar:[{...project(next).calendar[0],meetingId:"meeting-daily-agenda-23"}]};
const afterRelease=overlay(full,watchView(city,next,start+6000),start+6000);
assert.equal(full.aliases.size,0);
const expiredRelease=overlay(full,watchView(city,null,start+staleAfter),start+staleAfter);
const restored=projectCampaignRecords(city.id,expiredRelease,start+staleAfter);
assert.equal(restored.resolve({started:"2026-12-21",event:picked.id,eventDate:date}).event?.date,date);
const duplicate={...full,calendar:[...full.calendar,{...full.calendar[0],meetingId:"meeting-other-identity"}]};
assert.equal(overlay(duplicate,watchView(city,null,start),start).aliases.size,0);
const halted=step(next,[{...bare,status:"cancelled"}],start+2000);
assert.equal(overlay(full,watchView(city,halted,start+3000),start+3000).calendar.length,0);
assert.equal(afterRelease.calendar.length,1);
const verified=projectCampaignRecords(city.id,afterRelease,start+6000);
assert.equal(verified.resolve({started:"2026-12-21",event:picked.id,eventDate:date}).event?.date,date);
const different={...empty,calendar:[{...full.calendar[0],agendaUrl:"https://example.org/other"}]};
assert.equal(overlay(different,watchView(city,next,start+6000),start+6000).aliases.size,0);
const repeated=step(next,[{...posted,items:[...posted.items].reverse()}],start+2000);
assert.equal(repeated.meetings[0].changedAt,next.checkedAt);
assert.equal(token(repeated),token(next));
const moved=step(repeated,[{...posted,time:"10:30"}],start+3000);
assert.equal(moved.meetings[0].change,"moved");
assert.equal(moved.meetings[0].previousTime,"08:30");
assert.notEqual(token(moved),token(next));
const revised=step(moved,[{...posted,time:"10:30",items:[{title:title+" with revisions"}]}],start+4000);
assert.equal(revised.meetings[0].change,"revised");
assert.notEqual(token(revised),token(moved));
const stopped=step(revised,[{...bare,status:"cancelled"}],start+5000);
assert.equal(matches(stopped).length,0);
assert.equal(stopped.meetings[0].change,"cancelled");
assert.equal(overlay(project(revised),watchView(city,stopped,start+5000),start+5000).calendar.length,0);
assert.equal(step(stopped,[posted],start+6000).meetings[0].change,"restored");
const failedAfterCancellation=mergeEdition(stopped,prepare(city,{sources:[],meetings:[],partial:true},start+6000),city,start+6000);
for(const data of [failedAfterCancellation,stopped]){
  const at=start+7000+staleAfter;
  const guarded=overlay(project(revised),watchView(city,data,at),at);
  assert.equal(guarded.calendar.length,0);
  assert.equal(projectCampaignRecords(city.id,guarded,at).events.length,0);
  assert.equal(projectMeetingRecords(topic,guarded,at).items.length,0);
}
const rescheduled=step(next,[{...posted,day:"2026-12-27"}],start+3000);
const missed=step(rescheduled,[],start+4000);
assert.equal(overlay(project(next),watchView(city,missed,start+4000),start+4000).calendar.length,0);
const absent=step(revised,[],start+5000);
assert.equal(matches(absent).length,0);
assert.equal(watchView(city,absent,start+5000).saved.find(row=>row.meeting.id===posted.id)?.meeting.status,"listed");
const outage=mergeEdition(next,prepare(city,{sources:[],meetings:[],partial:true},start+2000),city,start+2000);
assert.equal(outage.lastSuccess,next.lastSuccess);
assert.equal(matches(outage).length,0);
assert.equal(watchView(city,next,start+1000+staleAfter).current.length,0);
assert.equal(watchView(county,next,start+1000).current.length,0);
assert.throws(()=>step(next,[bare],start));
assert.throws(()=>readAttempt(attempt([posted],start),city,start+31*60000));
assert.throws(()=>readEdition(next,county,start+1000));
assert.throws(()=>readEdition({...next,sources:["https://example.org/"]},city,start+1000));
assert.throws(()=>readEdition({...next,meetings:[{...next.meetings[0],extra:"hidden"}]},city,start+1000));
assert.throws(()=>attempt([bare,posted],start));
for(const bad of [
  {...bare,day:"2026-02-29"},{...bare,time:"25:20"},{...bare,url:"https://example.org/calendar"},
  {...posted,body:"Unknown board"},{...posted,agendaUrl:posted.agendaUrl!.replace("9001","9002")},
  {...posted,items:[{title:"bad\ntext"}]},{...posted,items:[{title,href:"https://example.org/"}]},
  {...bare,items:[{title}]},{...posted,items:[{title},{title}]},
])assert.throws(()=>attempt([bad],start));

const boundary=Date.parse("2026-12-23T16:30:00Z");
assert.equal(localMinute(boundary),"2026-12-23T08:30");
assert.equal(localMinute(Date.parse("2027-03-14T10:00Z")),"2027-03-14T03:00");
assert.ok(beforeStart(posted,boundary-1));
assert.ok(!beforeStart(posted,boundary));
assert.ok(beforeStart({...posted,time:undefined},boundary));
const sameDay=step(null,[posted],boundary-1000);
assert.equal(matches(sameDay,boundary)[0].kind,"agenda");
assert.equal(projectCampaignRecords(city.id,project(sameDay,boundary),boundary).events.length,0);
const one=project(sameDay,boundary);
assert.equal(overlay(one,watchView(city,sameDay,boundary),boundary).calendar.length,1);

// The calendar-only notice gets replaced with a different public provider
// ID when the agenda appears. Only the first-seen date carries across.
const url=speak+"/3000-board-of-county-commissioners-on-2026-12-23-10-00-am";
const notice:WatchMeeting={body,day:date,time:"10:00",url:"https://washoe-nv.legistar.com/Calendar.aspx",
  status:"listed",id:prefix+"legistar-123",items:[]};
const agenda:WatchMeeting={...notice,id:prefix+"speakup-3000",url,agendaUrl:url+"/agenda_items",
  commentClose:"2026-12-22T15:00",items:[{title:"For possible action on a new Axon contract",item:"9",
    href:url+"/agenda_items/6b1acc824425383b5e000564-9-recommendation"}]};
const countyStep=(prior:Edition|null,row:WatchMeeting,now:number)=>mergeEdition(prior,prepare(county,
  {meetings:[row],partial:false,sources:[speak,notice.url]},now),county,now);
const listed=countyStep(null,notice,start);
const published=countyStep(listed,agenda,start+1000);
assert.equal(published.meetings.length,1);
assert.equal(published.meetings[0].change,"posted");
assert.equal(published.meetings[0].firstSeen,listed.checkedAt);
const watch=(d:Edition)=>projectMeetingRecords(other,overlay(empty,watchView(county,d,start+5000),start+5000),start+5000).items[0];
assert.equal(watch(published).sourceUrl,agenda.items[0].href);
assert.match(watch(published).detail,/2026-12-22 15:00 PT/);
const later=countyStep(published,{...agenda,commentClose:"2026-12-22T16:00"},start+3000);
assert.notEqual(agendaToken(other.id,watch(later)),agendaToken(other.id,watch(published)));
console.log("Meeting watch passed for agenda matching, revisions, cancellations, stale data, source scope, Pacific time and deadline changes.");
