import {issueAgendaCount} from "@/lib/issue-tracker/agenda-alerts";
import { groupInbox } from "@/lib/organizing/inbox";

export const dynamic = "force-dynamic";

// A count for the signed-in bell only. No text, membership IDs or rosters.
export async function GET() {
  const headers = { "Cache-Control":"private, no-store, max-age=0", "Vary":"Cookie" };
  try {
    const {member, unread, partial, alerts} = await groupInbox();
    const agenda=member?await issueAgendaCount(alerts).catch(()=>({count:0,overlap:0,partial:true})):{count:0,overlap:0,partial:false};
    return Response.json({unread:member ? unread : 0, partial, agenda:agenda.count,overlap:agenda.overlap,agendaPartial:agenda.partial}, {headers});
  } catch { return Response.json({unread:0,partial:true},{headers,status:503}); }
}
