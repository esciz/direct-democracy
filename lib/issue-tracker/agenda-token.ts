import {createHash} from "node:crypto";
import type {TrackedMeeting} from "./meetings";

// Match the original tracker’s read receipts. The event remains the same
// when the day passes, but a revised item, source or date gets a new token.
export function agendaToken(issueId:string,item:Pick<TrackedMeeting,"day"|"title"|"reference"|"sourceUrl"|"schedule">){
  return createHash("sha256").update(JSON.stringify([issueId,"agenda",item.day,item.title,
    item.schedule??null,null,null,item.reference,null,[{label:"Agenda source",url:item.sourceUrl}],null])).digest("hex");
}
