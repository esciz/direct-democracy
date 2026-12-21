import {appendFile} from "node:fs/promises";

// Never suppress a scheduled check on a failed or missing status response.
// This guard only applies to automatic jobs. Never trust an upstream artifact.
const source=process.env.GITHUB_EVENT_NAME;
let due=true;
if(["schedule","workflow_run"].includes(source)){
  try{
    const res=await fetch("https://www.directyourdemocracy.com/api/calendar-health",
      {redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(res.ok){
      const {calendars,asOf,checks}=await res.json();
      const recent=(at,limit)=>Date.now()-Date.parse(at)>=0&&Date.now()-Date.parse(at)<limit*60_000;
      if(recent(asOf,5)&&calendars.length&&checks[0]?.verified?.length===calendars.length&&
          calendars.every(c=>recent(c.lastAutomatic?.checkedAt,50)&&checks[0].verified.includes(c.id)))due=false;
    }
  }catch{ /* Keep collecting. */ }
}
if(!due)console.log("Recent unattended readbacks verified. No retry due.");
await appendFile(process.env.GITHUB_OUTPUT,"due="+due+"\n");
