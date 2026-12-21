// Standalone offline fixtures. Never access a user account, post a comment
// or contact a real source unless explicitly passed --live.
import assert from "node:assert/strict";
import { prepare } from "../lib/meeting-watch/edition";
import { watchRegion } from "../lib/meeting-watch/registry";
import { calendarRows, collectWashoe, countyNotices } from "../lib/meeting-watch/washoe";
import { legistarMeeting } from "../lib/meeting-watch/washoe-legistar";
import { api, body, calendar, cdbg, county, detailBase, past, prefix, rss, speak, validWashoe, validWashoeSource } from "../lib/meeting-watch/washoe-policy";
import { savedWashoe } from "../lib/meeting-watch/washoe-saved";
import { postedAgenda, speakListings } from "../lib/meeting-watch/washoe-speakup";

const key="a".repeat(24);
const slug="777-board-of-county-commissioners-on-2026-12-15-10-00-am";
const html='<title> SpeakUp Washoe County, NV</title>';
const event='/meetings/'+slug;
const agenda=speak+"/"+slug+"/agenda_items";
const header='<section class="meeting" data-id="'+key+'" id="'+slug+'" recent="55" close_soon="1797292800">'+
  '<h2><a href="'+event+'">Board of County Commissioners on 2026-12-15 10:00 AM</a></h2>'+
  '<div class="time">Meeting Time: December 15, 2026 at 10:00am PST</div>'+
  '<div class="meeting_actions actions"><button>Closed for Comment December 14, 2026 at 4:00pm PST</button><div class="pull-right"></div></div></section>';
const one=speakListings(html+header).meetings[0];
const page=(n:number,title:string)=>{
  const uuid=String(n).repeat(24);
  const href=event+"/agenda_items/"+uuid+"-example";
  return header+'<ul id="agendas"><div class="agenda_item unique" data-id="'+uuid+'" data-meeting-id="'+key+'">'+
    '<div><h4><a href="'+href+'">'+title+'</a></h4></div><section class="quick_comments"><a href="'+href+'">9. private comment</a></section>'+
    '<span class="attachment_link"><a href="https://example.org">10. Staff file</a></span></div></ul>'+
    '<nav class="pagination"><li class="page active"><a href="#">'+n+'</a></li>'+
    (n===1?'<a href="'+event+'/agenda_items?page=2" rel="next">Next</a>':'')+'</nav>';
};
const first=page(1,"7.B.1. Recommendation to approve a county program.");
const second=page(2,"9. Approve the sheriff&#x27;s Axon amendment and quote Q-123. FOR POSSIBLE ACTION");
const article="https://washoelife.washoecounty.gov/washoe-county/upcoming-board-of-county-commissioners-meeting-1/";
const notice="Upcoming Washoe County Board of Commissioners Meeting will be December 15, 2026 at 10:00 a.m.";
const xml='<title>Commission Agenda | Washoe Life</title><atom:link href="'+rss+'" rel="self"/><item><link>'+article+'</link>'+
  '<category><![CDATA[Commission Agenda]]></category><description><![CDATA['+notice+']]></description></item>';
const publicNotice='<p>NOTICE IS HEREBY GIVEN that the Washoe County Board of County Commissioners will conduct a regularly scheduled public meeting on January 12, 2027, at 10:00 a.m. in the Washoe County Commission Chambers.</p>';
const id="1463288", guid="67D183BB-7ED0-4A54-B3BA-B9F5E6AA5983";
const detail=detailBase+"?ID="+id+"&GUID="+guid;
const ics="BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270112T100000\nSUMMARY:Board of County Commissioners\nCATEGORIES:MEETING\nEND:VEVENT\nEND:VCALENDAR";
const record='<title>Washoe County - Meeting of Board of County Commissioners on 1/12/2027</title>'+
  '<link href="Feed.ashx?M=CalendarDetail&amp;ID='+id+'&amp;GUID='+guid+'&amp;Title=Washoe"><span id="ctl00_ContentPlaceHolder1_lblDate">1/12/2027</span>';
const link=(mode:string)=>'<a href="View.ashx?M='+mode+'&amp;ID='+id+'&amp;GUID='+guid+'">Link</a>';
const leg='<tr><td>'+body+'</td><td>1/12/2027</td><td>'+link("IC")+'</td><td>10:00 AM</td><td>Chambers</td><td>'+link("A")+'</td></tr>';

async function main() {
  const region=watchRegion("washoe-county")!;
  assert.ok(validWashoeSource(speak)&&validWashoeSource(past)&&validWashoeSource(calendar)&&validWashoeSource(cdbg));
  assert.ok(!validWashoeSource(speak+"?next=//example.org")&&!validWashoeSource(agenda));
  const saved=savedWashoe();
  assert.ok(saved.meetings.length && saved.meetings.every(m=>validWashoe(m)&&!m.items.length&&!m.agendaUrl));
  assert.equal(one.row.commentClose,"2026-12-14T16:00");
  assert.equal(speakListings(html+header.replace("4:00pm","5:00pm")).meetings[0].row.commentClose,undefined);
  assert.equal(speakListings(html+header.replace("10:00am","11:00am")).meetings.length,0);
  assert.equal(speakListings(html+header.replace("Board of County","Board of Fire")).meetings.length,0);
  assert.throws(()=>speakListings("<html>access denied</html>"));
  const {meeting,partial}=await postedAgenda(one,async url=>url===agenda?first:second);
  assert.equal(partial,false);
  assert.deepEqual(meeting.items.map(i=>i.item),["7.B.1","9"]);
  assert.match(meeting.items[1].title,/sheriff's Axon/);
  assert.doesNotMatch(JSON.stringify(meeting),/private comment|Staff file/);
  assert.ok(validWashoe(meeting));
  for (const patch of [{day:"2026-12-16"},{id:prefix+"speakup-778"},{url:speak+"/other"},{body:"Planning Commission"},
    {agendaUrl:calendar},{items:[{...meeting.items[0],href:agenda.replace("777","778")+"/"+"1".repeat(24)+"-example"}]}])
    assert.equal(validWashoe({...meeting,...patch}),false);
  for (const revised of [second.replace('recent="55"','recent="56"'),second.replace('data-meeting-id="a','data-meeting-id="b'),
    second.replace('class="page active"><a href="#">2','class="page active"><a href="#">1'),second.replace('9. Approve','7.B.1. Approve')])
    await assert.rejects(postedAgenda(one,async url=>url===agenda?first:revised));
  await assert.rejects(postedAgenda(one,async()=>first.replace('?page=2','?page=4')));
  const outside=countyNotices(rss,xml);
  assert.equal(outside[0].day,"2026-12-15");
  assert.equal(outside[0].agendaUrl,undefined);
  assert.throws(()=>countyNotices(rss,xml.replace("will be","may be")));
  assert.throws(()=>countyNotices(rss,xml.replace(article,"https://example.org")));
  const cancelled=xml.replace("upcoming-","cancelled-").replace("will be","scheduled for").replace("a.m.","a.m. has been cancelled.");
  assert.equal(countyNotices(rss,cancelled)[0].status,"cancelled");
  assert.equal(countyNotices(cdbg,publicNotice)[0].time,"10:00");
  assert.throws(()=>countyNotices(cdbg,"BCC Second Reading: January 12, 2027"));
  const verified=legistarMeeting(detail,record,ics);
  assert.equal(verified.id,prefix+"legistar-"+id);
  assert.equal(verified.day,"2027-01-12");
  assert.equal(legistarMeeting(detail,record,ics.replace("SUMMARY","STATUS:CANCELLED\nSUMMARY")).status,"cancelled");
  assert.throws(()=>legistarMeeting(detail,record.replace(id,"9999999"),ics));
  assert.throws(()=>legistarMeeting(detail,record,ics.replace("20270112","20270115")));
  assert.throws(()=>legistarMeeting(detail,record,ics.replace(body,"County Clerk")));
  const [listing]=calendarRows(leg);
  assert.ok(listing.agendaUrl?.includes("M=A"));
  assert.equal(validWashoe({...listing,agendaUrl:listing.agendaUrl!.replace(id,"123")}),false);
  assert.equal(calendarRows(leg.replace(link("A"),link("M")))[0].agendaUrl,undefined);

  const now=Date.parse("2026-12-21T18:00:00Z");
  const sources=new Map([[speak,html+"<h4>No Meetings Scheduled</h4>"],[past,html+header],[agenda,first],[agenda+"?page=2",second],
    [rss,xml],[calendar,leg],[cdbg,publicNotice],[detail,record]]);
  const read=async (url:string)=>{
    if (sources.has(url)) return sources.get(url)!;
    if (url.startsWith(api+"?")) return "[]";
    if (url.includes("M=IC&ID="+id)) return ics;
    throw Error("fixture source unavailable");
  };
  const capture=prepare(region,await collectWashoe(now,read),now);
  assert.equal(capture.meetings.length,2);
  assert.ok(capture.meetings.find(m=>m.day==="2026-12-15")?.items.length);
  sources.set(rss,cancelled);
  const updated=await collectWashoe(now,read);
  const dropped=updated.meetings.find(m=>m.day==="2026-12-15");
  assert.equal(dropped?.status,"cancelled");
  assert.equal(dropped?.items.length,0);
  const down=await collectWashoe(now,async()=>{throw Error("unavailable");});
  assert.deepEqual(down,{meetings:[],sources:[],partial:true});
  sources.delete(rss);
  sources.delete(agenda+"?page=2");
  sources.set(county,'<title>Commission Agenda | Washoe Life</title><article><h2 class="entry-title"><a href="'+article+'">Notice</a></h2><div class="post-data">'+notice+'</div></article>');
  const fallback=prepare(region,await collectWashoe(now,read),now);
  assert.ok(fallback.partial&&fallback.sources.includes(county)&&fallback.meetings.every(m=>!m.items.length));
  console.log("Washoe meeting watch passed for official notices, scope, calendar identity, pagination, eComment times, cancellation and partial reads.");
  if(process.argv.includes("--live")){
    const live=prepare(region,await collectWashoe(),Date.now());
    console.log({sources:live.sources.length,partial:live.partial,meetings:live.meetings.map(m=>[m.id,m.day,m.time,m.status,m.items.length])});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
