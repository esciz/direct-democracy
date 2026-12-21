import {cityCalendar,districtCalendar,schoolFeed,publisher,validCarson,validCarsonSource} from "./carson-policy";
import {schoolPacketIndex,validSchoolPacket} from "./school-packet-policy";
import {cdbg,washoeGrantFeed,washoeNoticeFeed,api,calendar,commission,county,rss,speak,validWashoe,validWashoeSource} from "./washoe-policy";
import {nevadaNoticeSources,tourismCalendar,validNevadaMeeting,validNevadaSource} from "./nevada-notices";
import {legistarFeedSource} from "./legistar-calendar";
import type {WatchMeeting} from "./types";

export type Channel={name:string;url:string;seen:(sources:string[])=>boolean};
const channel=(name:string,url:string,seen:Channel["seen"]=s=>s.includes(url)):Channel=>({name,url,seen});
export const watches=[
  {id:"carson-city",name:"Carson City",state:"NV",stateName:"Nevada",timeZone:"America/Los_Angeles",zoneLabel:"PT",calendar:publisher,
    valid:(m:WatchMeeting)=>validCarson(m)||validNevadaMeeting(m)||validSchoolPacket(m),
    source:(url:string)=>validCarsonSource(url)||validNevadaSource(url)||url===schoolPacketIndex,
    channels:[
      channel("City calendar",cityCalendar),
      channel("Meeting agendas",publisher),
      channel("Nevada public notices","https://notice.nv.gov/",s=>nevadaNoticeSources.every(u=>s.includes(u))),
      channel("Tourism board schedule",tourismCalendar),
      channel("School board calendar",districtCalendar,s=>s.includes(schoolFeed)||s.includes(districtCalendar)),
    ]},
  {id:"washoe-county",name:"Washoe County",state:"NV",stateName:"Nevada",timeZone:"America/Los_Angeles",zoneLabel:"PT",calendar,
    valid:validWashoe,source:validWashoeSource,
    channels:[
      channel("Commission calendar",calendar),
      channel("Commission schedule",new URL("/DepartmentDetail.aspx?ID="+commission.departmentId+"&GUID="+commission.departmentGuid,calendar).href,
        s=>s.some(u=>legistarFeedSource(commission,u))),
      channel("Public comment portal",speak),
      channel("Commission notices",county,s=>s.includes(rss)||s.includes(county)),
      channel("County meeting data",api),
      channel("Nevada commission notices","https://notice.nv.gov/",s=>s.includes(washoeNoticeFeed)),
      channel("Nevada grant notices","https://notice.nv.gov/",s=>s.includes(washoeGrantFeed)),
      channel("Community development hearing notices",cdbg),
    ]},
] as const;

export type WatchRegion=typeof watches[number];
export const watchRegion=(id:string)=>watches.find(w=>w.id===id);
// Keep the older deployment readable while the expanded URL policies roll out.
export const watchPath=(region:WatchRegion,version:"v2"|"v3"="v3")=>"meeting-watch/"+version+"/"+region.id+".json";
export const watchHref=(id:string,meeting?:string)=>"/events/watch?communityId="+encodeURIComponent(id)+
  (meeting?"&meeting="+encodeURIComponent(meeting)+"#notice-"+encodeURIComponent(meeting):"");
