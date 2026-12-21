import assert from "node:assert/strict";
import {districtCalendar,publisher,schoolBoard,validCarson,validCarsonSource} from "../lib/meeting-watch/carson-policy";
import {districtText,granicusSchools,schoolFeed,schoolIcal} from "../lib/meeting-watch/carson-school";

const district=`Upcoming Board Meetings
Jan 12 2027
School Board Meeting
6:00 PM
Carson City Community Center, 851 E. William St., Carson City, NV 89701
Board Meeting Resources`;
const [listed]=districtText(district);
assert.deepEqual(listed,{
  id:"carson-school-2027-01-12",body:schoolBoard,day:"2027-01-12",time:"18:00",url:districtCalendar,status:"listed",items:[]
});
assert.ok(validCarson(listed));
assert.ok(validCarsonSource(schoolFeed));
assert.ok(!validCarsonSource(schoolFeed+"&other=1"));
assert.equal(districtText(district.replace("School Board","Canceled: School Board"))[0].status,"cancelled");
for(const other of [district.replace("Upcoming Board Meetings","Board schedule"),district.replace("Jan 12","Feb 30"),
  district.replace("Carson City","Reno"),district.replace("School Board","Other School Board"),
  district.replace("Board Meeting Resources",""),district.replace("6:00 PM","6 PM"),district+district])
  assert.deepEqual(districtText(other),[]);

const upcoming=`<table aria-labelledby="upcoming-events-heading">
  <tr><td><span class="visuallyHidden">Name, </span>Carson City School Board</td>
  <td><span class="visuallyHidden">Date, </span>Jan&nbsp; 12,&nbsp;2027 - 06:00&nbsp;PM</td>
  <td><a href="//carsoncity.granicus.com/AgendaViewer.php?view_id=2&amp;event_id=9998">Agenda</a></td></tr>
</table>`;
const [city]=granicusSchools(upcoming);
assert.deepEqual(city,{...listed,url:publisher});
assert.ok(validCarson(city));
assert.equal(granicusSchools(upcoming.replace("Carson City","Canceled: Carson City"))[0].status,"cancelled");
for(const wrong of [upcoming.replace("event_id","clip_id"),upcoming.replace("carsoncity.","malicious."),
  upcoming.replace("upcoming-events-heading","archived"),upcoming.replace("Carson City","Churchill County"),
  upcoming.replace("School Board","School Board Recognition"),upcoming.replace("06:00","06:61"),
  upcoming.replace("Jan&nbsp; 12","Feb 31"),upcoming.replace("</tr>",'<td><a href="//carsoncity.granicus.com/AgendaViewer.php?view_id=2&event_id=9999">Other</a></td></tr>')])
  assert.deepEqual(granicusSchools(wrong),[]);

const event=`BEGIN:VEVENT
UID:20270112-meeting
DTSTART;TZID=America/Los_Angeles:20270112T180000
SUMMARY:School Board Meeting
STATUS:CONFIRMED
END:VEVENT`;
const calendar=(events:string)=>`BEGIN:VCALENDAR
VERSION:2.0
METHOD:PUBLISH
BEGIN:VTIMEZONE
TZID:America/Los_Angeles
BEGIN:STANDARD
DTSTART:20261101T010000
RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11
END:STANDARD
END:VTIMEZONE
${events}
END:VCALENDAR`.replace(/\n/g,"\r\n");
assert.deepEqual(schoolIcal(calendar("")),[]);
assert.deepEqual(schoolIcal(calendar(event)),[listed]);
assert.deepEqual(schoolIcal(calendar(event.replace("School Board Meeting","School Board Me\n eting"))),[listed]);
assert.equal(schoolIcal(calendar(event.replace("CONFIRMED","CANCELLED")))[0].status,"cancelled");
assert.equal(schoolIcal(calendar(event.replace("School Board","POSTPONED: School Board")))[0].status,"cancelled");
const utc=event.replace(";TZID=America/Los_Angeles:20270112T180000",":20270113T020000Z");
assert.deepEqual(schoolIcal(calendar(utc)),[listed]);
const summer=utc.replace("20270113T020000","20270324T010000").replace("20270112-meeting","20270323-meeting");
assert.deepEqual(schoolIcal(calendar(event+"\n"+summer)).map(m=>[m.day,m.time]),[["2027-01-12","18:00"],["2027-03-23","18:00"]]);
for(const corrupt of [event.replace("CONFIRMED","TENTATIVE"),event.replace("SUMMARY:","SUMMARY:Different "),
  event.replace("UID:","RRULE:FREQ=WEEKLY\nUID:"),event.replace("TZID=America/Los_Angeles","TZID=America/Denver"),
  event.replace("TZID=America/Los_Angeles","VALUE=DATE"),event.replace("20270112T180000","20270314T023000"),
  event.replace("20270112T180000","20271107T013000"),event.replace("20270112T180000","20270229T180000"),
  event.replace("END:VEVENT",""),event+"\n"+event,utc.replace("020000Z","020000"),event.replace("UID:","UNRELATED:")]){
  assert.deepEqual(schoolIcal(calendar(corrupt)),[]);
}
assert.deepEqual(schoolIcal(calendar(event).replace("PUBLISH","CANCEL")),[]);
assert.deepEqual(schoolIcal(calendar(event).replace("END:VCALENDAR","")),[]);
console.log("Carson district dates passed for official feeds, scoped city rows, cancellation, timestamp and recurrence checks.");

// Exercise the collector with the main district site unavailable and with
// contradictory notices. Calendar-only evidence must remain non-actionable.
async function verifyCollection() {
  const {collectCarson}=await import("../lib/meeting-watch/carson");
  const now=Date.parse("2026-12-21T20:00:00Z");
  const empty='<table aria-labelledby="upcoming-events-heading"><tr><td>No upcoming events</td></tr></table>';
  const pages:Record<string,string>={[publisher]:empty,[schoolFeed]:calendar(event)};
  const read=async(url:string)=>{
    if(!pages[url])throw Error("Unavailable");
    return pages[url];
  };
  const one=await collectCarson(now,read);
  assert.ok(one.sources.includes(schoolFeed));
  assert.deepEqual(one.meetings,[listed]);
  pages[schoolFeed]=calendar("");
  const blank=await collectCarson(now,read);
  assert.ok(!blank.sources.includes(schoolFeed));
  assert.deepEqual(blank.meetings,[]);
  pages[publisher]=upcoming;
  assert.deepEqual((await collectCarson(now,read)).meetings,[city]);
  pages[districtCalendar]=district.replace("6:00","6 : 00");
  assert.deepEqual((await collectCarson(now,read)).meetings,[city]);
  pages[schoolFeed]=calendar(event.replace("180000","170000"));
  assert.deepEqual((await collectCarson(now,read)).meetings,[]);
  pages[schoolFeed]=calendar(event.replace("CONFIRMED","CANCELLED"));
  assert.deepEqual((await collectCarson(now,read)).meetings,[{...listed,status:"cancelled"}]);
  pages[publisher]=empty;
  pages[schoolFeed]=calendar("");
  pages[districtCalendar]='<article><div class="fsTitle">School Board Meeting</div><time class="fsStartTime" datetime="2027-01-12T18:00:00-07:00"></time></article>'+district;
  assert.deepEqual((await collectCarson(now,read)).meetings,[],"Bad timestamp must not be masked by the text fallback");
}
verifyCollection().then(()=>console.log("District collector fallback and source conflicts passed.")).catch(err=>{console.error(err);process.exitCode=1;});
