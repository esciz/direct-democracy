import {civicEventDay} from "../events/lifecycle";
import {schoolBoard} from "./carson-policy";
import type {WatchMeeting} from "./types";

// The Carson City district's School Board page links directly to this public
// "View Agendas" folder. Never accept an arbitrary Drive folder as a source.
export const schoolPacketIndex="https://drive.google.com/drive/folders/198r2RNzw25hyXzfwEUWurPGMfv5eUdax";
export const schoolDriveId=/^[A-Za-z0-9_-]{20,56}$/;
export const packetViewer=(file:string)=>"https://drive.google.com/file/d/"+file+"/view";
export function schoolPacketId(day:string,file:string){
  // Preserve case in Google's ID while keeping the public key lowercase.
  return "carson-school-packet-"+day+"-"+[...file].map(c=>c.charCodeAt(0).toString(16)).join("");
}
export function validSchoolPacket(m:WatchMeeting):boolean {
  const key=m.agendaUrl?.match(/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{20,56})\/view$/)?.[1];
  return !!key&&m.url===schoolPacketIndex&&m.body===schoolBoard&&m.id===schoolPacketId(m.day,key)&&
    m.status==="listed"&&/^20\d\d-\d\d-\d\d$/.test(m.day)&&civicEventDay(m.day)===m.day&&
    !!m.time&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.time)&&
    m.label===undefined&&m.commentClose===undefined&&Array.isArray(m.items)&&m.items.length===0;
}
