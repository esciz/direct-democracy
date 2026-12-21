import {timingSafeEqual} from "node:crypto";
import {minutes,unattended,type Run} from "./reliability";

export function authorized(header:string|null,key:string|undefined,environment:string|undefined){
  if(environment!=="production"||!header||!key||key.length<32)return false;
  const expected=Buffer.from("Bearer "+key),actual=Buffer.from(header);
  return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export function due(history:Run[],ids:string[],now:number){
  const last=history.find(r=>unattended(r.trigger));
  return !last||ids.some(id=>!last.verified.some(v=>v.id===id&&v.sources&&
    now>=Date.parse(v.checkedAt)&&now-Date.parse(v.checkedAt)<55*minutes));
}
