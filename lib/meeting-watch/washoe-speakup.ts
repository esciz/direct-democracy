import { nevadaMeetingDate } from "../public-meetings/nevada-agency-sources";
import { normalizeWhitespace, stripHtml } from "../public-meetings/shared";
import { body, clock, prefix, speak, speakerIdentity, validWashoe } from "./washoe-policy";
import type { WatchItem, WatchMeeting } from "./types";

export type Header = { row: WatchMeeting; key: string; revision: string };
const origin = new URL(speak).origin;
const attr = (s:string, name:string) => s.match(new RegExp("\\s"+name+"=[\"']([^\"']*)[\"']","i"))?.[1] ?? "";
export const clean = (s:string) => normalizeWhitespace(stripHtml(s).replace(/&#(x[\da-f]{1,6}|\d{1,7});/gi,(_,n:string) => {
  const value = Number.parseInt(n.replace(/^x/i,""), /^x/i.test(n)?16:10);
  return value <= 0x10ffff ? String.fromCodePoint(value) : "";
}));
const unsafe = /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;

function header(attrs:string, section:string): Header | undefined {
  const slug = attr(attrs,"id"), key = attr(attrs,"data-id");
  const url = speak + "/" + slug;
  const token = speakerIdentity(url);
  if (!token || !/^[0-9a-f]{24}$/.test(key)) return;
  const title = section.match(/<h2\b[^>]*>[\s\S]*?<a\b([^>]*)>([^<]+)<\/a>[\s\S]*?<\/h2>/i);
  if (!title || attr(title[1],"href") !== url.slice(origin.length)) return;
  const heading = clean(title[2]);
  const named = /^Board of County Commissioners on (20\d\d-\d\d-\d\d) (\d\d?:\d\d [AP]M)(?: - (.+))?$/i.exec(heading);
  const stamp = clean(section.match(/<div class="time">([\s\S]*?)<\/div>/i)?.[1] ?? "");
  const shown = /^Meeting Time: ([a-z]+ \d{1,2}, 20\d{2}) at (\d{1,2}:\d\d\s*[ap]m) P[DS]T$/i.exec(stamp);
  if (!named || !shown || /\b(test|postponed|joint meeting)\b/i.test(heading)) return;
  const day = nevadaMeetingDate(shown[1]), time = clock(shown[2]);
  if (!day || !time || day !== named[1] || time !== clock(named[2])) return;
  const status = /\bcancell?ed\b/i.test(heading+" "+attr(attrs,"status")) ? "cancelled" :
    /\brescheduled\b/i.test(heading) ? "rescheduled" : "listed";
  const row:WatchMeeting = {id:prefix+"speakup-"+token[1],body,day,time,url,status,items:[]};
  if (named[3] && !unsafe.test(named[3]) && named[3].length<=200) row.label = named[3];
  // A meeting time or the request-to-speak cutoff is not an eComment deadline.
  // Require both the displayed Pacific date and the matching provider timestamp.
  const actions = section.match(/<div class="meeting_actions [^"]*">([\s\S]*?)<div class="pull-right">/i)?.[1] ?? "";
  const end = clean(actions).match(/\b(?:Closed for Comment|(?:Comment(?:ing)?|Comments?) Closes? (?:on )?|Open for Comment Until)\s*([a-z]+ \d\d?, 20\d\d) at (\d\d?:\d\d\s*[ap]m) (P[DS]T)\b/i);
  if (end && status !== "cancelled") {
    const closingDay = nevadaMeetingDate(end[1]), closingTime = clock(end[2]);
    const local = closingDay+"T"+closingTime;
    if (closingDay && closingTime && local <= day+"T"+time &&
        Date.parse(local+(end[3].toUpperCase()==="PDT"?"-07:00":"-08:00")) === Number(attr(attrs,"close_soon"))*1000)
      row.commentClose = local;
  }
  if (validWashoe(row)) return {row,key,revision:attr(attrs,"recent")};
}

export function speakListings(html:string, start="0000-01-01", end="9999-12-31") {
  if (!/<title>\s*SpeakUp Washoe County, NV\s*<\/title>/i.test(html)) throw Error("Unknown county portal");
  const sections = [...html.matchAll(/<section\b([^>]*\bclass="meeting"[^>]*)>([\s\S]*?)<\/section>/gi)];
  if (!sections.length && !/<h4>\s*No Meetings Scheduled\s*<\/h4>/i.test(html)) throw Error("No meeting list");
  const meetings:Header[] = [];
  let partial = false;
  for (const [,attrs,section] of sections) {
    if (!/-board-of-county-commissioners\b/.test(attr(attrs,"id"))) continue;
    const listedDay = attr(attrs,"id").match(/-on-(20\d\d-\d\d-\d\d)-/)?.[1] ??
      nevadaMeetingDate(clean(section.match(/<div class="time">([\s\S]*?)<\/div>/i)?.[1] ?? ""));
    if (listedDay && (listedDay<start || listedDay>end)) continue;
    const found = header(attrs,section);
    if (!found) partial=true;
    else meetings.push(found);
  }
  return {meetings,partial};
}

// Parse only the official heading anchor inside a numbered agenda item.
// Do not fetch comment threads, attachments, signup forms or individual profiles.
function agendaPage(html:string, expected:Header, page:number) {
  const { row,key,revision } = expected;
  const base = row.url + "/agenda_items";
  const root = html.match(/<section\b([^>]*\bclass="meeting"[^>]*)>([\s\S]*?)<\/section>/i);
  const actual = root && header(root[1],root[2]);
  if (!actual || actual.key !== key || actual.revision !== revision || JSON.stringify(actual.row) !== JSON.stringify(row))
    throw Error("Agenda identity or revision changed");
  const list = html.match(/<ul id="agendas">([\s\S]*?)<\/ul>/i)?.[1];
  if (!list) throw Error("Missing posted agenda");
  const items:WatchItem[] = [];
  let partial = false;
  for (const block of list.split(/<div\s+class="agenda_item\s+/i).slice(1)) {
    const attrs = block.slice(0, block.indexOf(">"));
    const id = attr(attrs,"data-id");
    const heading = block.match(/^\S*"[^>]*>\s*<div>\s*<h4>\s*<a\b([^>]*)>([\s\S]*?)<\/a>\s*<\/h4>/i);
    if (!heading || attr(attrs,"data-meeting-id") !== key || !/^[a-f0-9]{24}$/.test(id)) throw Error("Unbound agenda row");
    const href = origin + attr(heading[1],"href");
    if (!href.startsWith(base+"/"+id+"-")) throw Error("Foreign agenda item");
    const match = /^(\d{1,3}(?:\.[A-Za-z0-9]{1,4}){0,5})\.\s+(.+)$/.exec(clean(heading[2]));
    if (!match) continue; // non-numbered time labels, section headers and attendance rosters
    const [,item,title] = match;
    if (title.length>3500 || unsafe.test(title)) { partial=true; continue; }
    items.push({item,title,href});
  }
  const nav = html.match(/<nav class="pagination">([\s\S]*?)<\/nav>/i)?.[1];
  if (!nav && page>1) throw Error("Missing agenda pagination");
  const current = nav?.match(/<li class="page active">\s*<a\b[^>]*>(\d+)<\/a>/)?.[1];
  if (nav && Number(current) !== page) throw Error("Wrong agenda page");
  const links = [...(nav ?? "").matchAll(/<a\b([^>]+)>/gi)].map(m=>m[1]).filter(s=>attr(s,"rel")==="next");
  if (links.some(s=>origin+attr(s,"href")!==base+"?page="+(page+1))) throw Error("Unbound agenda pagination");
  return {items, partial, next:links.length>0};
}

export async function postedAgenda(record:Header, read:(url:string)=>Promise<string>) {
  const {row} = record;
  const agendaUrl = row.url+"/agenda_items";
  const items: WatchItem[] = [];
  const seen = new Set<string>();
  let partial=false;
  for (let page=1;page<=12;page++) {
    const slice = agendaPage(await read(agendaUrl+(page===1?"":"?page="+page)),record,page);
    partial ||= slice.partial;
    for (const item of slice.items) {
      if (seen.has(item.item!)) throw Error("Conflicting or repeated reference");
      seen.add(item.item!);
      if (items.length>=160) partial=true;
      else items.push(item);
    }
    if (!slice.next) {
      const meeting = {...row,agendaUrl,items};
      if (!items.length || !validWashoe(meeting)) throw Error("Unconfirmed agenda");
      return {meeting,partial};
    }
  }
  throw Error("Agenda pagination limit");
}
