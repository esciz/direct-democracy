import {meetingTime, nevadaMeetingDate, sourceLinks} from "../public-meetings/nevada-agency-sources";
import {stripHtml, normalizeWhitespace} from "../public-meetings/shared";
import {cityBodies, granicusKey, publisher} from "./carson-policy";
import type {WatchItem, WatchMeeting} from "./types";

const entities:Record<string,string> = {ldquo:"“", rdquo:"”", lsquo:"‘", rsquo:"’", ndash:"–", mdash:"—", lt:"<", gt:">", apos:"'"};
const text = (s:string) => normalizeWhitespace(stripHtml(s.replace(/<span\b[^>]*class=["']visuallyHidden["'][^>]*>[\s\S]*?<\/span>/gi,""))
  .replace(/&(#x[a-f\d]{1,6}|#\d{1,7}|[a-z]{2,10});/gi, (_,key:string)=>{
    if (!key.startsWith("#")) return Object.hasOwn(entities,key) ? entities[key] : "&"+key+";";
    const point = key[1].toLowerCase()==="x" ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return point<=0x10ffff ? String.fromCodePoint(point) : "�";
  }));
const unsafe = /[<>\u0000-\u001F\u007F-\u009F\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]/;
const pacific = new Intl.DateTimeFormat("en-US", {timeZone:"America/Los_Angeles", hourCycle:"h23", hour:"2-digit", minute:"2-digit"});
export const localTime = (value:string) => pacific.format(new Date(value));

function timeOf(day:string, value:string) {
  const valueTime = meetingTime(day,value);
  return valueTime.meetingTimeKnown ? localTime(valueTime.meetingDate) : undefined;
}

function cityBody(title:string) {
  const candidate = normalizeWhitespace(title.replace(/\*|\b(?:cancelled|canceled|rescheduled|postponed)\b/gi,""))
    .replace(/^[\s:–—-]+|[\s:–—-]+$/g,"").replace(/^Carson City /i,"")
    .replace(/\s+(?:(?:special|regular)\s+)?meeting\s*$/i,"");
  return cityBodies.find(body=>body.toLowerCase()===candidate.toLowerCase());
}

type Listing = {meeting:WatchMeeting;viewer?:string};
export function granicusListings(html:string, from:string, through:string) {
  const upcoming = html.match(/<table\b[^>]*aria-labelledby=["']upcoming-events-heading["'][^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!upcoming || !/<td\b/i.test(upcoming)) throw Error("Carson upcoming table unavailable");
  const listings:Listing[] = [];
  let partial = false;
  for (const [content,archive] of [[upcoming,false],[html.replace(upcoming,""),true]] as const) {
    for (const row of content.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
      if (archive && !/\blistingRow\b/i.test(row[1])) continue;
      const cells = [...row[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
      if (!cells.length) continue;
      const title = text(cells[0][1]), body = cityBody(title);
      if (!body) {
        if (!archive && /\b(?:Board of Supervisors|Planning Commission)\b/i.test(title)) partial=true;
        continue;
      }
      const dateText = text(cells[1]?.[1]??"");
      const day = nevadaMeetingDate(dateText);
      if (!day) { partial=true; continue; }
      if (day < from || day > through) continue;
      const agendas = [...new Set(sourceLinks(row[2],publisher).filter(a=>/^agenda\b/i.test(a.label)&&granicusKey(a.href)).map(a=>a.href))];
      const viewer = agendas[0];
      const expected = archive ? "clip" : "event";
      const ids = new Set([...row[2].matchAll(/(?:https:)?\/\/carsoncity\.granicus\.com\/(?:AgendaViewer|MediaPlayer)\.php\?view_id=2&(?:amp;)?(event|clip)_id=([1-9]\d{0,11})(?=['"&\s])/gi)]
        .map(m=>"carson-granicus-"+m[1]+"-"+m[2]));
      const [id] = ids;
      if (agendas.length>1 || ids.size!==1 || !id.startsWith("carson-granicus-"+expected+"-") ||
          viewer && granicusKey(viewer)!==id) {partial=true;continue;}
      const status = /cancell?ed|postponed/i.test(title) ? "cancelled" : /rescheduled/i.test(title) ? "rescheduled" : "listed";
      // The archive's timestamp is often the start of the recording. It is
      // not reliable evidence of the scheduled start of a public meeting.
      const time = archive ? undefined : timeOf(day,dateText);
      listings.push({meeting:{id,day,body,time,status,url:publisher,items:[]}, viewer});
    }
  }
  return {listings,partial};
}

// Granicus HTML has a notice header and numbered H2/H3 docket headings.
// Supporting paragraphs, comment instructions, staff contacts and attachments
// cannot themselves supply an action item, matter number or date.
export function carsonAgenda(html:string, meeting:WatchMeeting, viewer:string) {
  if (granicusKey(viewer)!==meeting.id || meeting.status==="cancelled") throw Error("Unbound Carson agenda");
  const head = text(html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i)?.[1]??"");
  const header = head.match(/^CARSON CITY CONSOLIDATED MUNICIPALITY (?:AMENDED |REVISED )?NOTICE OF THE (?:SPECIAL |REGULAR )?MEETING OF THE (.+?) Day: Date: Time: (.+?) Location:/i);
  if (!header || header[1].toLowerCase()!==meeting.body.toLowerCase() || nevadaMeetingDate(header[2])!==meeting.day ||
      /\b(?:cancell?ed|postponed)\b/i.test(header[2])) throw Error("Unverified Carson agenda header");
  const time = timeOf(meeting.day,header[2]);
  if (meeting.time && time && meeting.time!==time) throw Error("Carson agenda time differs from listing");
  const items = new Map<string,WatchItem>();
  const conflicts = new Set<string>();
  let numbered = 0, partial = false;
  for (const h of html.matchAll(/<(h[23])\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const heading = text(h[2]).match(/^(\d{1,3}\.(?:[a-z]\d{0,2})?)\s+(.+)$/i);
    if (!heading) continue;
    numbered++;
    const [,item,value] = heading;
    if (!/\b(?:for possible action|public hearing)\b/i.test(value) ||
        /\b(?:approval of (?:the )?minutes|adjourn(?:ment)?|public comment|discussion only|no action|cancell?ed|withdrawn|postponed|tabled)\b/i.test(value)) continue;
    const title = value.replace(/\s*\([^()]{0,200}@[^()]{0,100}\)\.?\s*$/,"").trim();
    if (!title || unsafe.test(title) || /@|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(title) || title.length>1200) {
      partial = true; continue;
    }
    const key = item.toLowerCase();
    if (items.has(key) && items.get(key)?.title!==title) conflicts.add(key);
    items.set(key,{title,item});
  }
  for (const key of conflicts) items.delete(key);
  return {
    meeting:{...meeting,time:time??meeting.time,agendaUrl:viewer,items:[...items.values()].slice(0,160)},
    partial:partial || !numbered || !!conflicts.size || items.size>160,
  };
}
