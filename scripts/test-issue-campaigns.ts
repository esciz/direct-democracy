import assert from "node:assert/strict";
import { topicById } from "../lib/issue-tracker/topics";
import { projectMeetings } from "../lib/ai/meeting-index";
import { agendaToken } from "../lib/issue-tracker/agenda-token";
import { projectCampaignRecords, type CampaignRecords } from "../lib/organizing/campaign-records";
import { applyCampaign, campaignViews } from "../lib/organizing/campaigns";
import type { CivicSource } from "../lib/organizing/sources";
import { applyGroupUpdate, groupUpdates } from "../lib/organizing/updates";
import { emptyBoard, ForumError, forumDestination, updateBoard, type Actor } from "../lib/participation/forum";
import { issueForumPath } from "../lib/participation/issue";

// Synthetic local groups, private choices and a calendar that changes under an open form.
const owner = {id:"private-organizer", moderator:false};
const member = {id:"private-volunteer", moderator:false};
const visitor = {id:"private-visitor", moderator:false};
const now = Date.parse("2030-04-01T15:00Z");
const event: CivicSource = {id:"event-1", date:"2030-04-05", kind:"event", title:"Board meeting",
  detail:"See agenda", href:"/events/local"};
function calendar(row?: CivicSource): CampaignRecords {
  const events = row ? [row] : [];
  return {events, decisions:[], resolve(input) {
    const item = events.find(e => e.id === input.event) ?? null;
    return {event:item, decision:null, choices:[], matches:[], upcoming:!!item,
      changed:!!item && item.date !== input.eventDate};
  }};
}

type Fields = Record<string,string>;
function form(fields: Fields) {
  const fd = new FormData();
  for (const [key,value] of Object.entries(fields)) fd.set(key,value);
  return fd;
}

for (const [id,foreign] of [["carson-data-centers","washoe-surveillance"],["washoe-surveillance","carson-data-centers"]]) {
  const issue = topicById(id)!;
  const place = issue.communityId;
  const board = emptyBoard();
  updateBoard(board, owner, form({action:"create-group", issue:id, name:"Local questions", purpose:"Review the public documents."}), undefined, place);
  const g = board.groups[0];
  const group = g.id;
  const path = issueForumPath("groups", issue, group) + "#campaigns";
  assert.equal(forumDestination(path),path);
  assert.equal(forumDestination(path.replace(id,foreign)),null);
  const membership = (action: string) => updateBoard(board, member, form({action,group,issue:id}), undefined, place);
  membership("join");
  let records = calendar(event);
  const views = (actor: Actor | null) => campaignViews(board,actor,group,records,now);
  const change = (actor: Actor | null, action: string, fields: Fields = {}) => {
    const c = views(actor)[0];
    return applyCampaign(board,actor,form({group,action,campaign:c?.id ?? "",revision:c?.revision ?? "",...fields}),records,now,place);
  };
  function rejected(code:string, action:()=>unknown) {
    const before = structuredClone(board);
    assert.throws(action,e=>e instanceof ForumError && e.message===code);
    assert.deepEqual(board,before);
  }
  const draft = {title:"Ask for a report",goal:"Request a public report.",target:"10",issue:id,
    meeting:event.id,meetingDate:event.date,petition:"We would like a public report."};
  rejected("restricted",()=>change(member,"create",draft));
  rejected("invalid",()=>change(owner,"create",{...draft,issue:foreign,communityId:topicById(foreign)!.communityId}));
  rejected("invalid",()=>change(owner,"create",{...draft,issue:"unknown"}));
  const duplicate = form({...draft,action:"create",group});
  duplicate.append("issue",id);
  rejected("invalid",()=>applyCampaign(board,owner,duplicate,records,now,place));
  rejected("invalid",()=>applyCampaign(board,owner,form({...draft,action:"create",group}),records,now));

  const yes = {enabled:"1",meetingDate:event.date};
  change(owner,"create",{...draft,issue:"",title:"Unlinked campaign"});
  rejected("unavailable",()=>change(member,"speak",{...yes,issue:id}));
  change(owner,"create",draft);
  assert.equal(views(member)[0].issueId,id);
  assert.equal(views(member)[1].issueId,undefined);
  assert.deepEqual(views(visitor),[]);
  assert.deepEqual(views(null),[]);
  rejected("restricted",()=>change(visitor,"speak",yes));
  rejected("signin",()=>change(null,"speak",yes));
  rejected("stale",()=>change(member,"speak",{enabled:"1"}));
  const notices = () => groupUpdates(board,owner,group,place,[],now,records)?.updates;
  const before = notices();
  change(member,"speak",yes);
  change(member,"speak",yes);
  assert.deepEqual(notices(),before);
  const aggregate = views(owner)[0];
  assert.equal(aggregate.volunteers,1);
  assert.equal(aggregate.speaking,false);
  assert.equal(aggregate.attending+aggregate.signatures+aggregate.supporters,0);
  assert.ok(!JSON.stringify(aggregate).includes(member.id));
  assert.equal(views(member)[0].speaking,true);
  change(member,"rsvp",yes);
  change(member,"sign",yes);
  change(member,"support",yes);
  change(member,"speak",{enabled:"0"});
  assert.equal(views(owner)[0].volunteers,0);
  assert.equal(views(owner)[0].attending,1);
  assert.equal(views(owner)[0].signatures,1);
  assert.equal(views(owner)[0].supporters,1);
  change(member,"speak",yes);
  const priorRevision = views(member)[0].revision;
  membership("leave");
  assert.equal(g.campaigns![0].speakers?.length,0);
  membership("join");
  assert.equal(views(member)[0].speaking,false);
  rejected("stale",()=>change(member,"speak",{...yes,revision:priorRevision}));

  change(member,"speak",yes);
  const moved = {...event,date:"2030-04-06"};
  records = calendar(moved);
  assert.equal(views(member)[0].reconfirmSpeaking,true);
  assert.equal(views(owner)[0].volunteers,0);
  rejected("stale",()=>change(member,"speak",yes));
  const updated = {...yes,meetingDate:moved.date};
  change(member,"speak",updated);
  change(owner,"meeting",{meeting:moved.id,meetingDate:moved.date});
  assert.equal(views(member)[0].speaking,true);
  assert.equal(views(owner)[0].volunteers,1);
  const replacement = {...moved,id:"event-2"};
  records = calendar(replacement);
  change(owner,"meeting",{meeting:replacement.id,meetingDate:replacement.date});
  assert.equal(views(owner)[0].volunteers,0);
  assert.equal(views(member)[0].reconfirmSpeaking,false);
  change(member,"speak",updated);
  records = calendar();
  assert.equal(views(owner)[0].volunteers,0);
  rejected("unavailable",()=>change(owner,"speak",updated));
  change(owner,"close");
  rejected("closed",()=>change(member,"speak",updated));
  change(member,"speak",{enabled:"0"});
  assert.equal(g.campaigns![0].speakers?.length,0);
}
// Two different campaigns track a single agenda item. Neither organizer
// has picked an RSVP meeting yet. Use the real public calendar projection.
{
  const board = emptyBoard();
  const place = "carson-city";
  const issue = "carson-data-centers";
  const body = {id:"city", level:"city", name:"Board of Supervisors", jurisdiction:"Carson City, NV",
    active:true, seed_source_id:"carson-city-board-of-supervisors"};
  const agenda = "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=9999";
  const meeting = {id:"meeting-agenda", governing_body:body.name, public_body_id:body.id,
    jurisdiction:body.jurisdiction, meeting_date:"2030-04-03", title:body.name, agenda_url:agenda,
    ingestion_status:"parsed", review_status:"approved"};
  const proposal = {id:"sample", title:"For possible action on a data center proposal", meeting_id:meeting.id,
    source_url:agenda, item_number:"6.a", source_page:2, parser_status:"parsed", confidence_score:0.95,
    source_document_type:"agenda", source_text:"Private raw text"};
  function projection(changes = {}, edit = {}, when = now) {
    const {calendar} = projectMeetings({bodies:[body], events:[{...meeting,...changes}], actions:[], votes:[],
      items:[{...proposal,...edit}, {...proposal,...edit,id:"copy"}]});
    return projectCampaignRecords(place,{calendar, votes:[], aliases:new Map()},when);
  }
  const records = projection();
  const row = records.upcomingForIssue!(issue)[0];
  assert.ok(row);
  assert.deepEqual(records.upcomingForIssue!("washoe-surveillance"),[]);
  updateBoard(board, owner, form({action:"create-group",name:"Agenda watchers",purpose:"Plan meeting participation."}));
  const group = board.groups[0].id;
  updateBoard(board, member, form({action:"join",group}));
  for (const title of ["Ask a question","Prepare testimony"]) {
    applyCampaign(board,owner,form({action:"create",group,issue,title,goal:"Review the available evidence.",target:"5"}),records,now,place);
  }
  const view = (actor:Actor|null, source = records, when = now) => groupUpdates(board,actor,group,place,[],when,source);
  const alerts = (source = records, when = now) => view(member,source,when)!.updates.filter(u=>u.issueId);
  const change = (fields:Fields, source = records, actor = member) =>
    applyGroupUpdate(board,actor,form({group,...fields}),place,[],now,source);
  const prefs = (fields: Fields) => change({action:"preferences",revision:view(member)!.revision,...fields});
  assert.equal(view(null),null);
  assert.equal(view(visitor),null);
  assert.equal(alerts().length,1);
  const alert = alerts()[0];
  assert.equal(alert.id,"issue-agenda-"+agendaToken(issue,row));
  assert.equal(alert.href,"/events/meeting-agenda?communityId=carson-city");
  assert.equal(alert.issueId,issue);
  assert.equal(alert.kind,"event");
  assert.ok(alert.notify && !alert.read);
  assert.doesNotMatch(JSON.stringify(alert),/private-|Private raw text|speakers|rsvps/);
  const read = {action:"read",target:alert.id};
  assert.throws(()=>change(read,records,visitor),/restricted/);
  prefs({enabled:"event",muted:"on"});
  assert.equal(view(member)!.unread,0);
  assert.equal(alerts()[0].notify,false);
  prefs({enabled:"campaign"});
  assert.equal(alerts()[0].notify,false);
  prefs({enabled:"event"});
  assert.equal(view(member)!.unread,1);
  change(read);
  assert.equal(view(member)!.unread,0);
  assert.equal(alerts(projection())[0].read,true);
  assert.equal(view(owner)!.updates.find(u=>u.issueId)!.read,false);

  const newUrl = agenda + "1";
  for (const source of [
    projection({}, {title:"Consider a revised data center proposal"}),
    projection({}, {item_number:"7.b"}),
    projection({meeting_status:"rescheduled",meeting_date:"2030-04-06"}),
    projection({agenda_url:newUrl},{source_url:newUrl}),
  ]) {
    const revised = alerts(source);
    assert.equal(revised.length,1);
    assert.notEqual(revised[0].id,alert.id);
    assert.ok(revised[0].notify && !revised[0].read);
    assert.throws(()=>change(read,source),/stale/);
  }
  assert.deepEqual(alerts(projection({meeting_status:"cancelled"})),[]);
  assert.deepEqual(alerts(projection({review_status:"pending"})),[]);
  assert.deepEqual(alerts(projection({}, {title:"Discussion only on a data center proposal"})),[]);
  const past = Date.parse("2030-04-04T07:00Z");
  assert.deepEqual(alerts(projection({},{},past),past),[]);
  const [first,second] = board.groups[0].campaigns!;
  first.closedAt = new Date(now).toISOString();
  assert.equal(alerts().length,1);
  second.deadline = "2030-03-31";
  assert.deepEqual(alerts(),[]);
  delete second.deadline;
  updateBoard(board,member,form({action:"leave",group}));
  assert.equal(view(member),null);
  assert.throws(()=>change(read),/restricted/);
}
console.log("Issue campaign permissions, private comment plans, agenda alerts, preferences, revisions and withdrawals passed.");
