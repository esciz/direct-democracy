import {z} from "zod";
import trials from "../../data/seed/meeting-watch-trials.json";
import {boardSchema,collectBoard} from "../../lib/meeting-watch/legistar-board";
import {beforeStart} from "../../lib/meeting-watch/edition";

// This entry point cannot publish, write snapshots or touch account records.
async function main(){
  if(process.env.BLOB_READ_WRITE_TOKEN)throw Error("Trial must be isolated");
  const manifest=z.array(boardSchema).min(1).max(40).parse(trials);
  if(new Set(manifest.map(b=>b.id)).size!==manifest.length)throw Error("Duplicate board");
  const selected=manifest.filter(b=>!process.argv[2]||process.argv[2]===b.id);
  if(!selected.length)throw Error("Missing board");
  for(const board of selected){
    const now=Date.now();
    const {observation:o,annual,discovered,rejected}=await collectBoard(board,now);
    const upcoming=o.meetings.filter(m=>m.status!=="cancelled"&&beforeStart(m,now,board.timeZone)).length;
    const result={id:board.id,timeZone:board.timeZone,checkedAt:new Date(now).toISOString(),discovered,
      verified:o.meetings.length,upcoming,rejected,status:o.partial?"incomplete":!upcoming?"awaiting future listings":"verified",
      feeds:annual.filter(url=>o.sources.includes(url)),meetings:o.meetings.map(({day,time,status,url})=>({day,time,status,url}))};
    console.log(JSON.stringify(result));
    if(o.partial||o.sources.length!==annual.length+o.meetings.length)process.exitCode=1;
  }
}
main().catch(()=>{console.error("Calendar trial failed validation.");process.exitCode=1;});
