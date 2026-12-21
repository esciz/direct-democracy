import "server-only";
import {trackerViewer} from "./follows";
import {topics} from "./topics";
import {meetingRecords} from "./meetings";
import {agendaToken} from "./agenda-token";

// The bell needs neither the news and finance datasets nor members' plans.
// Only a count, never a topic, leaves the server via the polling endpoint.
export async function issueAgendaCount(groupAlerts:readonly {item:{id:string;read:boolean}}[]=[]){
  const viewer=await trackerViewer();
  if(!viewer.available || !viewer.canFollow)return {count:0,overlap:0,partial:!viewer.available};
  const selected=topics.filter(t=>viewer.follows[t.id]);
  const alerts=new Set<string>();
  let partial=false;
  await Promise.all(selected.map(async t=>{
    const records=await meetingRecords(t).catch(()=>null);
    if(!records?.agendasAvailable){partial=true;return;}
    if(records.watchPartial)partial=true;
    const items=records.items.filter(a=>a.kind==="upcoming").sort((a,b)=>a.day.localeCompare(b.day));
    const seen=new Set(viewer.follows[t.id]);
    const unique=new Set(items.map(item=>agendaToken(t.id,item)));
    for(const key of [...unique].slice(0,250)){
      if(!seen.has(key))alerts.add(key);
    }
  }));
  const alsoInGroups=new Set(groupAlerts.filter(a=>!a.item.read).map(a=>a.item.id));
  const overlap=[...alerts].filter(id=>alsoInGroups.has("issue-agenda-"+id)).length;
  return {count:alerts.size,overlap,partial};
}
