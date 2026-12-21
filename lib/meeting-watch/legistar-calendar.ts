// A department's public RSS link is advertised on DepartmentDetail.aspx.
// Calendar.aspx defaults to this month and can paginate an annual view.
// The department feed supplies discovery keys only, never a final meeting.
export type LegistarBoard = {
  calendar: string;
  body: string;
  departmentId: string;
  departmentGuid: string;
};
export type LegistarListing = {
  id: string;
  guid: string;
  day: string;
  time: string;
  detail: string;
  ical: string;
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const numeric = /^[1-9]\d{0,11}$/;
const validDay = (day:string) => /^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0,10) === day;
const pad = (n:number) => String(n).padStart(2,"0");

function portal(board:LegistarBoard) {
  if (!/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.legistar\.com\/Calendar\.aspx$/.test(board.calendar) ||
      !numeric.test(board.departmentId) || !uuid.test(board.departmentGuid) || !board.body.trim())
    throw Error("Invalid Legistar board");
  return new URL(board.calendar).origin;
}

function annual(board:LegistarBoard,year:string) {
  return portal(board)+"/Feed.ashx?M=DDC&ID="+board.departmentId+"&GUID="+board.departmentGuid+"&Mode="+year;
}

export function legistarFeeds(board:LegistarBoard,start:string,end:string):string[] {
  if (!validDay(start) || !validDay(end) || end<start || +end.slice(0,4)-Number(start.slice(0,4))>1)
    throw Error("Invalid Legistar window");
  return [...new Set([start.slice(0,4),end.slice(0,4)])].map(year=>annual(board,year));
}
export function legistarFeedSource(board:LegistarBoard,url:string) {
  const year = url.slice(-4);
  return /^20\d\d$/.test(year) && url===annual(board,year);
}

const decode = (s:string) => s.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,"&").trim();

function feedListing(board:LegistarBoard,year:string,entry:string):LegistarListing | undefined {
  const value=(tag:string)=>{
    const fields=[...entry.matchAll(new RegExp("<"+tag+">([^<]+)</"+tag+">","g"))];
    return fields.length===1 ? decode(fields[0][1]) : "";
  };
  const title=value("title");
  const base=board.body+" - ";
  if (value("category")!==board.body || !title.startsWith(base)) return;
  const parsed=/^(\d\d?)\/(\d\d?)\/(20\d\d) - (\d\d?):([0-5]\d)\s*([AP])M$/i.exec(title.slice(base.length));
  if (!parsed || parsed[3]!==year || +parsed[4]<1 || +parsed[4]>12) return;
  const day=year+"-"+pad(+parsed[1])+"-"+pad(+parsed[2]);
  const time=pad(+parsed[4]%12+(parsed[6].toUpperCase()==="P"?12:0))+":"+parsed[5];
  if (!validDay(day)) return;
  const origin=portal(board);
  const link=value("link");
  const gateway=origin+"/Gateway.aspx?M=MD&From=RSS&ID=";
  if (!link.startsWith(gateway)) return;
  const parts=link.slice(gateway.length).split("&GUID=");
  const [id,guid]=parts;
  if (parts.length!==2 || !numeric.test(id) || !uuid.test(guid)) return;
  const ids=[...entry.matchAll(/<guid\b[^>]*>([^<]*)<\/guid>/g)];
  if (ids.length!==1 || !ids[0][1].toUpperCase().startsWith(guid.toUpperCase()+"-")) return;
  // Never pass an incoming feed URL directly to a network reader.
  const keys="ID="+id+"&GUID="+guid;
  return {id,guid,day,time,detail:origin+"/MeetingDetail.aspx?"+keys,ical:origin+"/View.ashx?M=IC&"+keys};
}

// Parse only Legistar's narrow DDC RSS format. An unexpected participant,
// time, URL, duplicate event ID or truncated listing leaves coverage partial.
export function legistarFeedRows(board:LegistarBoard,url:string,xml:string,windowStart?:string) {
  if (!legistarFeedSource(board,url) || xml.length>6_000_000 ||
      /<!|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(xml) ||
      !/<rss\s[^>]*>\s*<channel>/.test(xml) || !/<\/channel>\s*<\/rss>\s*$/.test(xml))
    throw Error("Unrecognized Legistar calendar feed");
  const header=xml.split("<item>",1)[0];
  const self=[...header.matchAll(/<atom:link\s+href="([^"]+)"\s+rel="self"/g)];
  const department=portal(board)+"/Gateway.aspx?M=DD&From=RSS&ID="+board.departmentId+
    "&GUID="+board.departmentGuid+"&Mode1=DDC&Mode2="+url.slice(-4);
  const channel=[...header.matchAll(/<link>([^<]+)<\/link>/g)];
  if (!header.includes("<generator>Legistar</generator>") || self.length!==1 || decode(self[0][1])!==url ||
      channel.length!==1 || decode(channel[0][1])!==department)
    throw Error("Legistar calendar identity mismatch");
  // A successfully published empty year has one specific sentinel item.
  // Bare channels, malformed responses and foreign placeholders are failures.
  if (xml.includes("<title>No records</title>")) {
    const item=xml.slice(header.length).match(/^<item>\s*<title>No records<\/title>\s*<link>([^<]+)<\/link>\s*<guid isPermaLink="false">0<\/guid>\s*<description>Currently, there are no records that match this feed's criteria\.<\/description>\s*<pubDate>[^<]+<\/pubDate>\s*<\/item>\s*<\/channel>\s*<\/rss>\s*$/);
    if (!item || decode(item[1])!==department) throw Error("Unbound empty Legistar calendar");
    return {partial:false,rows:[] as LegistarListing[]};
  }
  const rows=new Map<string,LegistarListing>(),duplicates=new Set<string>();
  let partial=false, count=0;
  for (const [,entry] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    if (++count>1200) throw Error("Legistar calendar size limit");
    const row=feedListing(board,url.slice(-4),entry);
    if (!row) {
      // A deferred meeting has no start. Ignore only exact, out-of-window
      // dates for this board. Keep malformed and current deferrals partial.
      const titles=[...entry.matchAll(/<title>([^<]+)<\/title>/g)];
      const title=titles.length===1?decode(titles[0][1]):"";
      const stamp=title.startsWith(board.body+" - ")?/^(\d\d?)\/(\d\d?)\/(20\d\d) \(DEFERRED\)$/.exec(title.slice(board.body.length+3)):null;
      const day=stamp&&stamp[3]+"-"+pad(+stamp[1])+"-"+pad(+stamp[2]);
      if(day && windowStart && validDay(windowStart) && validDay(day) && day.startsWith(url.slice(-4)) && day<windowStart &&
         decode(entry.match(/<category>([^<]+)<\/category>/)?.[1]??"")===board.body)continue;
      partial=true;
      continue;
    }
    if (rows.has(row.id)) { partial=true; duplicates.add(row.id); }
    rows.set(row.id,row);
  }
  for (const id of duplicates) rows.delete(id);
  if (count!==(xml.match(/<item\b/g)??[]).length || count!==(xml.match(/<\/item>/g)??[]).length)
    throw Error("Malformed Legistar calendar items");
  if (!rows.size) throw Error("No recognized Legistar calendar items");
  return {partial,rows:[...rows.values()]};
}

// Legistar exports a single floating local event. Keep those wall-clock
// values intact for the caller's jurisdiction. Never infer a national zone.
export function legistarIcal(ics:string,body:string) {
  const lines=ics.trim().replace(/\r?\n[ \t]/g,"").split(/\r?\n/);
  const start=lines.indexOf("BEGIN:VEVENT"),end=lines.indexOf("END:VEVENT");
  if (lines[0]!=="BEGIN:VCALENDAR" || lines.at(-1)!=="END:VCALENDAR" ||
      start<1 || end<=start || lines.lastIndexOf("BEGIN:VEVENT")!==start || lines.lastIndexOf("END:VEVENT")!==end ||
      lines.some(l=>/^(?:RRULE|RDATE|EXDATE|RECURRENCE-ID)[:;]/i.test(l)))
    throw Error("Ambiguous iCalendar event");
  const field=(key:string)=>{
    const values=lines.filter(l=>l.startsWith(key+":") || l.startsWith(key+";"));
    if (values.length>1 || (values.length && (!values[0].startsWith(key+":") ||
        (key!=="METHOD" && (lines.indexOf(values[0])<start || lines.indexOf(values[0])>end)))))
      throw Error("Ambiguous iCalendar field");
    return values[0]?.slice(key.length+1).replace(/\\([,;\\])/g,"$1") ?? "";
  };
  const when=/^(20\d\d)(\d\d)(\d\d)T([01]\d|2[0-3])([0-5]\d)00$/.exec(field("DTSTART"));
  if (!when || field("SUMMARY")!==body) throw Error("Unbound iCalendar event");
  const day=when[1]+"-"+when[2]+"-"+when[3], time=when[4]+":"+when[5];
  const note=field("DESCRIPTION");
  const signal=[note,field("LOCATION"),field("STATUS"),field("METHOD")].join(" ");
  if (!validDay(day) || /\bpostponed\b/i.test(signal)) throw Error("Unconfirmed calendar start");
  const status=/\b(?:cancell?ed|cancel)\b/i.test(signal)?"cancelled":/\brescheduled\b/i.test(signal)?"rescheduled":"listed";
  return {day,time,note,status} as const;
}
