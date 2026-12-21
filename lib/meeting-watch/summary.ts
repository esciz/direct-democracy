import {createHash} from "node:crypto";
import {axonAgenda} from "./evidence";

// Use editorial text only for the exact source and wording reviewed. Later
// revisions revert to the new official excerpt until a fresh review.
const reviewed=new Map([
  [axonAgenda.item,{hash:"3d10a1d2b27506ea431ec41f5ea0d2d3038f33f8696dff9460bedcb745de1363",
    title:"Proposed Axon extension for March 2027 through February 2035, including privately funded drone capabilities"}],
  [axonAgenda.transfer,{hash:"578d905b4cf6ab3ecfd7d3f5bc4b721c49b874043d01afef1b96610279f4b41b",
    title:"Proposed transfer of up to $500,000 in existing federal recovery funds for the Children’s Behavioral Health Center"}],
]);
export function agendaExcerpt(title:string,href?:string){
  const review=href&&reviewed.get(href);
  if(review&&createHash("sha256").update(title).digest("hex")===review.hash)return review.title;
  if(title.length<=240)return title;
  return title.slice(0,237).replace(/\s+\S*$/,"")+"…";
}
