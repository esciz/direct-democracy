// Offline official-page fixtures. Only --live reads public source pages.
import assert from "node:assert/strict";
import {collectCarson} from "../lib/meeting-watch/carson";
import {carsonAgenda,granicusListings} from "../lib/meeting-watch/carson-agenda";
import {publisher, cityCalendar, districtCalendar, schoolBoard, validCarson, validCarsonSource} from "../lib/meeting-watch/carson-policy";
import {districtMeeting,savedCarson} from "../lib/meeting-watch/carson-saved";
import {prepare} from "../lib/meeting-watch/edition";
import {watchRegion} from "../lib/meeting-watch/registry";

const now=Date.parse("2026-12-21T20:00:00Z");
const region=watchRegion("carson-city")!;
const viewer="https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&event_id=7134";
const cityNext=cityCalendar+"/-curm-1/-cury-2027";
const body="Board of Supervisors";
const upcoming=(content:string)=>'<table aria-labelledby="upcoming-events-heading"><tbody>'+content+'</tbody></table>';
const empty=upcoming("<tr><td>Currently there are no Upcoming Events</td></tr>");
const row=(href:string,title=body,date="January 7, 2027")=>
  '<tr><td><span class="visuallyHidden">Name, </span>'+title+'</td><td>'+date+' - 08:30&nbsp;AM</td><td><a href="'+href+'">Agenda</a></td></tr>';
const heading=(item:string,title:string)=>'<h3><span>'+item+'</span><span><p>'+title+'</p></span></h3>';
const agenda='<header>Carson City Consolidated Municipality Notice of the Meeting of the '+body+
  ' Day: Date: Time: Thursday January 7, 2027 Beginning at 8:30 am Location: City Hall</header>'+
  '<p>For Possible Action: Fictitious footer or supporting narrative</p>'+
  heading("1.","For Possible Action: Approval of the Minutes")+
  heading("2.a","For Possible Action: Consider a water treatment contract. (Staff, staff@example.org).")+
  heading("2.b","Staff discussion only about data centers")+
  heading("2.c","For Possible Action: Withdrawn after posting")+
  heading("3.a","SUP-25-001 Public Hearing: Proposed &ldquo;water&rdquo; utility tariff");
const cal=(id:number,title:string,date:string,next="")=>
  '<table><td class="calendar_day" aria-label="Scheduled events, '+date+'">'+
  '<div class="calendar_item"><span class="calendar_eventtime">4:00 PM</span>'+
  '<a href="/Home/Components/Calendar/Event/'+id+'/14">'+title+'</a></div></td></table>'+
  (next ? '<a href="'+next+'">Next Month</a>' : "");
const board='<article><div class="fsTitle">School Board Meeting</div><time datetime="2027-01-12T18:00:00-08:00" class="fsStartTime"></time></article>';

async function fixtures() {
  const pages:Record<string,string>={
    [publisher]:upcoming(row(viewer.replace("&","&amp;"))),
    [viewer]:agenda,
    [cityCalendar]:cal(12,"Planning Commission","December 22, 2026",cityNext),
    [cityNext]:cal(13,"Carson City Culture &amp; Tourism Authority","January 11, 2027")+
      cal(14,"CANCELED: 9-1-1 Surcharge Advisory Committee","January 26, 2027")+
      cal(15,"Community Flu Clinic","January 19, 2027"),
    [districtCalendar]:board,
  };
  const read=async (key:string)=>{
    if (!Object.hasOwn(pages,key)) throw Error("Offline fixture unavailable");
    return pages[key];
  };
  const first=prepare(region,await collectCarson(now,read),now);
  assert.equal(first.partial,false);
  assert.ok(first.sources.includes(cityNext));
  assert.equal(first.meetings.length,5);
  const m=first.meetings.find(m=>m.agendaUrl)!;
  assert.equal(m.id,"carson-granicus-event-7134");
  assert.equal(m.time,"08:30");
  assert.equal(m.day,"2027-01-07");
  assert.deepEqual(m.items,[
    {item:"2.a",title:"For Possible Action: Consider a water treatment contract."},
    {item:"3.a",title:"SUP-25-001 Public Hearing: Proposed “water” utility tariff"},
  ]);
  assert.equal(first.meetings.find(m=>m.id==="carson-calendar-14")?.status,"cancelled");
  assert.equal(first.meetings.find(m=>m.body===schoolBoard)?.time,"18:00");
  assert.equal(first.meetings.find(m=>m.id==="carson-calendar-13")?.day,"2027-01-11");
  assert.equal(first.meetings.find(m=>m.id==="carson-calendar-13")?.time,"16:00");
  for (const entry of first.meetings) assert.ok(validCarson(entry));
  assert.ok(!validCarson({...m,agendaUrl:viewer.replace("7134","7135")}));
  assert.ok(!validCarson({...m,body:schoolBoard}));
  assert.ok(!validCarson({...m,url:publisher+"#calendar"}));
  assert.ok(!validCarson({...m,agendaUrl:undefined}));
  assert.ok(!validCarson({...m,items:[{...m.items[0],href:viewer}]}));
  assert.ok(!validCarsonSource(cityNext+"?redirect=other"));
  assert.ok(!validCarsonSource("https://example.org/"));
  assert.ok(!validCarsonSource(viewer));

  for (const bad of [agenda.replace(body,"Planning Commission"),agenda.replace("January 7","January 8"),
    agenda.replace("8:30 am","2:30 pm"),"<title>Access denied</title>"]) {
    assert.throws(()=>carsonAgenda(bad,m,viewer),/Unverified|differs/);
  }
  const conflict=carsonAgenda(agenda+heading("2.A","For Possible Action: Other item")+
    heading("4.a","For Possible Action: Unsafe &#x202e; title")+
    heading("4.b","For Possible Action: Unsafe &lt;html&gt; title"),m,viewer);
  assert.equal(conflict.partial,true);
  assert.deepEqual(conflict.meeting.items.map(i=>i.item),["3.a"]);
  const duplicate=carsonAgenda(agenda+heading("2.a","For Possible Action: Consider a water treatment contract."),m,viewer);
  assert.deepEqual(duplicate.meeting.items,m.items);
  const clip=viewer.replace("event_id","clip_id");
  const historical=granicusListings(empty+row(clip).replace("<tr>",'<tr class="listingRow">').replace("08:30","08:24"),
    "2027-01-02","2027-02-02").listings[0];
  assert.equal(historical.meeting.time,undefined);
  assert.equal(carsonAgenda(agenda,historical.meeting,clip).meeting.time,"08:30");
  const mixed=granicusListings(upcoming(row(viewer).replace("</td></tr>",'<a href="'+viewer+'2">Agenda</a></td></tr>')),
    "2027-01-02","2027-02-02");
  assert.equal(mixed.partial,true);
  assert.equal(mixed.listings.length,0);

  pages[cityCalendar]=cal(77,body,"January 7, 2027").replace("4:00 PM","8:30 AM");
  delete pages[districtCalendar];
  const paired=await collectCarson(now,read);
  assert.equal(paired.meetings.length,1);
  assert.equal(paired.meetings[0].agendaUrl,viewer);
  assert.equal(paired.partial,false);
  pages[cityCalendar]=pages[cityCalendar].replace(body,"CANCELED: "+body);
  const canceled=await collectCarson(now,read);
  assert.equal(canceled.partial,true);
  assert.equal(canceled.meetings.length,1);
  assert.equal(canceled.meetings[0].status,"cancelled");
  delete pages[cityCalendar];
  const partial=await collectCarson(now,read);
  assert.equal(partial.partial,true);
  assert.equal(partial.meetings.find(m=>m.id==="carson-granicus-event-7134")?.agendaUrl,viewer);
  assert.ok(partial.sources.includes(cityNext));
  assert.ok(partial.meetings.some(m=>m.id==="carson-calendar-13"&&m.time==="16:00"));
  assert.ok(!partial.meetings.some(m=>m.id==="carson-calendar-13567"),"No saved data in live collection");
  pages[cityNext]=cal(13,"Carson City Culture &amp; Tourism Authority","December 22, 2026");
  const wrongMonth=await collectCarson(now,read);
  assert.ok(!wrongMonth.sources.includes(cityNext));
  assert.ok(!wrongMonth.meetings.some(m=>m.id==="carson-calendar-13"));
  delete pages[cityNext];
  pages[viewer]="unavailable";
  assert.equal((await collectCarson(now,read)).meetings.length,0);
  pages[publisher]=upcoming(row(viewer,"Canceled — Board of Supervisors"));
  const notice=(await collectCarson(now,read)).meetings[0];
  assert.equal(notice.status,"cancelled");
  assert.equal(notice.agendaUrl,undefined);
  pages[publisher]=empty;
  assert.equal((await collectCarson(now,read)).meetings.length,0);
  pages[publisher]="<h1>Access check</h1>";pages[districtCalendar]=board;
  await assert.rejects(collectCarson(now,read),/No Carson City calendar/);
  assert.equal(districtMeeting("2027-01-12T18:00:00-07:00","listed"),undefined);
  assert.equal(districtMeeting("2027-02-30T18:00:00-08:00","listed"),undefined);
  const saved=savedCarson();
  assert.ok(saved.meetings.every(m=>validCarson(m)&&m.body===schoolBoard&&!m.items.length&&!m.agendaUrl));
  console.log("Carson watch passed for calendar scope, source binding, action headings, timestamps, cancellations and partial coverage.");
}
async function main() {
  await fixtures();
  if (process.argv.includes("--live")) {
    const at=Date.now();
    const observed=prepare(region,await collectCarson(at),at);
    console.log({sources:observed.sources,partial:observed.partial,meetings:observed.meetings.map(m=>({
      id:m.id,body:m.body,day:m.day,time:m.time,actionHeadings:m.items.length,
    }))});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
