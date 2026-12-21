// GitHub collector only. Production pages load only the pure URL policy.
// The calendar itself is independent of the district's agenda folder.
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {civicEventDay} from "../../lib/events/lifecycle";
import {schoolBoard} from "../../lib/meeting-watch/carson-policy";
import {packetViewer,schoolDriveId,schoolPacketId,schoolPacketIndex,validSchoolPacket} from "../../lib/meeting-watch/school-packet-policy";
import type {Observation,WatchMeeting} from "../../lib/meeting-watch/types";
import {parsePublicDriveFolder} from "../../lib/public-meetings/nevada-agency-sources";
import {extractPdfTextIsolated} from "../../lib/public-meetings/pdf-native-text";

const limit=60*1024*1024;
const folder="https://drive.google.com/drive/folders/";
const headingDate=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"long",month:"long",day:"numeric",year:"numeric"});
type Reader={index:(url:string)=>Promise<string>;cover:(file:string)=>Promise<string>};

async function bytes(res:Response,size:number,mime:RegExp) {
  if(res.status!==200||!res.body||Number(res.headers.get("content-length"))>size||!mime.test(res.headers.get("content-type")??"")){
    await res.body?.cancel();
    throw Error("Unexpected public school document");
  }
  const reader=res.body.getReader(),chunks:Uint8Array[]=[];
  let total=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    if((total+=value.byteLength)>size){await reader.cancel();throw Error("School document too large");}
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function index(url:string) {
  if(!url.startsWith(folder)||!schoolDriveId.test(url.slice(folder.length)))throw Error("Invalid district folder");
  const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
  return (await bytes(res,3_000_000,/^text\/html(?:;|$)/i)).toString("utf8");
}

async function cover(file:string) {
  if(!schoolDriveId.test(file))throw Error("Invalid document");
  const options={redirect:"manual",signal:AbortSignal.timeout(45000)} as const;
  let res=await fetch("https://drive.google.com/uc?export=download&id="+file,options);
  if(res.status===303||res.status===302){
    await res.body?.cancel();
    const location=res.headers.get("location")??"";
    if(location!=="https://drive.usercontent.google.com/download?id="+file+"&export=download"&&
       location!=="https://drive.usercontent.google.com/download?export=download&id="+file)throw Error("Unexpected redirect");
    res=await fetch(location,options);
  }
  const pdf=await bytes(res,limit,/^application\/(?:pdf|octet-stream)(?:;|$)/i);
  if(pdf.subarray(0,5).toString()!=="%PDF-")throw Error("Not a PDF packet");
  const dir=await mkdtemp(join(tmpdir(),"school-packet-"));
  try{
    const path=join(dir,"packet.pdf");
    await writeFile(path,pdf,{mode:0o600});
    const parsed=await extractPdfTextIsolated(path,{timeoutMs:30000,maxBytes:limit,maxTextChars:8000});
    // Require a complete first page. Later discussion or an attached copy
    // of another meeting's agenda must never supply a missing time.
    const pages=parsed.text.split(/\f|-- 1 of \d+ --/);
    if(pages.length<2)throw Error("Incomplete agenda cover");
    return pages[0];
  }finally{await rm(dir,{recursive:true,force:true});}
}

export function schoolPacketCover(text:string,day:string,file:string):WatchMeeting|undefined {
  if(!schoolDriveId.test(file)||!/^20\d\d-\d\d-\d\d$/.test(day)||civicEventDay(day)!==day)return;
  const start="CARSON CITY SCHOOL DISTRICT 1402 West King Street Carson City, Nevada "+
    headingDate.format(Date.parse(day))+" SCHOOL BOARD MEETING LOCATION OF MEETING:";
  const clean=text.replace(/\s+/g," ").trim();
  if(!clean.startsWith(start)||/\b(?:cancell?ed|postponed|withdrawn|rescheduled)\b/i.test(clean))return;
  // A workshop may have a different start even on the same cover page.
  const calls=[...clean.matchAll(/\bCALL BOARD MEETING TO ORDER\b/gi)];
  if(calls.length!==1)return;
  const time=clean.slice(calls[0].index).match(/^CALL BOARD MEETING TO ORDER [—–-] (\d{1,2}):([0-5]\d) ([AP])\.?M\.? \d+\. Adoption of the Agenda\b/i);
  if(!time||+time[1]<1||+time[1]>12)return;
  const clock=String(+time[1]%12+(time[3].toUpperCase()==="P"?12:0)).padStart(2,"0")+":"+time[2];
  const row:WatchMeeting={body:schoolBoard,day,time:clock,status:"listed",url:schoolPacketIndex,
    agendaUrl:packetViewer(file),id:schoolPacketId(day,file),items:[]};
  return validSchoolPacket(row)?row:undefined;
}

function verifiedIndex(body:string,name:string) {
  if(!body.includes("<title>"+name+" - Google Drive</title>"))throw Error("Unexpected district folder name");
  const entries=parsePublicDriveFolder(body);
  if(!entries.length||entries.length>=50||new Set(entries.map(x=>x.id)).size!==entries.length||
     entries.some(x=>!schoolDriveId.test(x.id)))throw Error("Incomplete public directory");
  return entries;
}

export async function collectSchoolPackets(now:number,read:Reader={index,cover}):Promise<Observation> {
  if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.BLOB_READ_WRITE_TOKEN)throw Error("Isolated collector only");
  const today=civicEventDay(new Date(now))!;
  const end=new Date(Date.parse(today)+60*86_400_000).toISOString().slice(0,10);
  const years=verifiedIndex(await read.index(schoolPacketIndex),"Board Meeting Agendas");
  const meetings:WatchMeeting[]=[];
  let partial=false,count=0,checked=0;
  for(const year of new Set([today.slice(0,4),end.slice(0,4)])){
    const dirs=years.filter(x=>x.folder&&x.name===year);
    if(!dirs.length&&year!==today.slice(0,4))continue;
    if(dirs.length!==1){partial=true;continue;}
    try{
      const files=verifiedIndex(await read.index(folder+dirs[0].id),year);
      checked++;
      // Only today's and upcoming meeting packets qualify. Skip past packets
      // to avoid repeatedly fetching large archival PDFs on hourly checks.
      const days=Map.groupBy(files.filter(x=>!x.folder&&x.name.startsWith(year+"-")&&/agenda|cancel|withdraw|postpone|reschedule/i.test(x.name)),x=>x.name.slice(0,10));
      for(const [day,docs] of days){
        if(day<today||day>end)continue;
        if(docs.length!==1||docs[0].name!==day+" Agenda & Supporting Material.pdf"||civicEventDay(day)!==day||++count>3){
          partial=true;continue;
        }
        try{
          const packet=schoolPacketCover(await read.cover(docs[0].id),day,docs[0].id);
          if(packet)meetings.push(packet);else partial=true;
        }catch{partial=true;}
      }
    }catch{partial=true;}
  }
  return {meetings,sources:checked?[schoolPacketIndex]:[],partial:partial||!checked};
}
