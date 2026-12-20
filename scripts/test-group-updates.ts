import assert from "node:assert/strict";
import { applyGroupUpdate, flaggedUpdates, groupUpdates, kinds, needsSources } from "../lib/organizing/updates";
import { updateBoard, emptyBoard, forumDestination, ForumError, type Actor } from "../lib/participation/forum";
import type { CivicSource } from "../lib/organizing/sources";
import { civicEventDay } from "../lib/events/lifecycle";

// Pure synthetic boards only. No requests, delivery systems or stored accounts.
const owner = { id:"private-founder", moderator:false };
const reader = { id:"private-reader", moderator:false };
const other = { id:"private-other", moderator:false };
const mod = { id:"private-mod", moderator:true };
const mine = "/groups?communityId=reno&view=mine";
const path = mine + "&group=12345678-1234-1234-1234-123456789abc";
assert.equal(forumDestination(path),path);
assert.equal(forumDestination("/groups?view=mine"),"/groups?view=mine");
assert.equal(forumDestination(mine+"&group=../../admin"),mine);
assert.equal(forumDestination(mine+"&group="+"-".repeat(36)),mine);
assert.equal(forumDestination(mine+"&next=https://example.invalid"),mine);
assert.equal(forumDestination("/groups?communityId=../&view=mine"),null);
const now = Date.now() + 60_000;
const day = (n: number) => civicEventDay(new Date(now + n * 86400000))!;
const event: CivicSource = { id:"event-1", kind:"event", title:"Transit plan workshop", detail:"Meeting at the library",
  date:day(4),href:"/events/meeting-1" };
const decision: CivicSource = { ...event,id:"decision-1",kind:"decision",title:"Transit budget adopted",date:day(-2) };
const vote: CivicSource = { ...event,id:"vote-1",kind:"vote",date:day(0),href:"/voting?question=abc" };
const petition: CivicSource = { ...event,id:"petition-1",kind:"petition",date:day(0),href:"/petitions/abc" };
const news: CivicSource = { ...event,id:"news-1",kind:"news",date:day(-1),href:"/news/mention-1" };
const catalog = [event, decision, vote, petition, news];
const message = { title:"Choose a transit option", kind:"event", body:"Review the public workshop agenda.", source:event.id };
type Fields = Record<string, string|string[]>;
function form(action:string, fields:Fields) {
  const value = new FormData();
  value.set("action",action);
  for (const [name, entry] of Object.entries(fields)) {
    for (const item of [entry].flat()) value.append(name,item);
  }
  return value;
}
function sample(closed = false) {
  const board = emptyBoard();
  const manage = (actor:Actor, action:string, fields:Fields={}) =>
    updateBoard(board,actor,form(action, { group:board.groups[0]?.id ?? "", ...fields }));
  manage(owner,"create-group",{ name:"Local transit",purpose:"Review transit options.",approval:closed?"on":"" });
  const group = board.groups[0];
  manage(reader,"join");
  const view = (actor:Actor|null, sources = catalog) => groupUpdates(board,actor,group.id,"reno",sources,now);
  const change = (actor:Actor|null, action:string, fields:Fields={}, sources = catalog) =>
    applyGroupUpdate(board,actor,form(action, {group:group.id,...fields}),"reno",sources,now);
  const deny = (actor:Actor|null, action:string, fields:Fields, status:string, sources = catalog) => {
    const before = structuredClone(board);
    assert.throws(() => change(actor,action,fields,sources), error => error instanceof ForumError && error.message === status);
    assert.deepEqual(board,before);
  };
  const prepare = (fields:Fields={}) => {
    change(owner,"draft",{...message,revision:view(owner)!.draftRevision,...fields});
    return { revision:view(owner)!.draftRevision };
  };
  return {board,group,manage,view,change,deny,prepare};
}

{
  const {board,group,view,deny,manage,change,prepare} = sample(true);
  for (const person of [null,reader,mod,other]) {
    assert.equal(view(person),null);
    deny(person,"draft",message,person ? "restricted":"signin");
  }
  assert.equal(needsSources(group),false);
  const version = prepare();
  assert.equal(needsSources(group),true);
  assert.equal(view(owner)!.draft?.href,event.href);
  assert.deepEqual(flaggedUpdates(board,mod),[]);
  manage(owner,"approve",{request:group.requests[0].id});
  assert(!view(reader)!.draft && !view(reader)!.draftRevision);
  assert(!JSON.stringify(view(reader)).includes(message.title));
  for (const action of ["draft","publish","discard","keywords"]) deny(reader,action,version,"restricted");
  deny(owner,"draft",{...message,revision:""},"stale");
  deny(owner,"publish",{},"stale");
  for (const bad of [[],[{...event,title:"Changed"}],[{...event,date:day(-1)}],[event,event],[{...event,href:"//example.invalid"}]]) {
    assert(view(owner,bad)!.draft?.stale);
    deny(owner,"publish",version,"stale",bad);
  }
  const latest = prepare({title:"Edited headline"});
  deny(owner,"publish",version,"stale");
  assert.equal(change(owner,"publish",{...latest,title:"Injected",href:"https://example.invalid"}).status,"published");
  deny(owner,"publish",latest,"stale");
  assert(!view(owner)!.draft);
  assert.equal(view(owner)!.unread,0);
  assert.equal(view(reader)!.unread,1);
  const item = view(reader)!.updates[0];
  assert.equal(item.title,"Edited headline");
  assert.equal(item.href,event.href);
  assert(!view(reader,[])!.updates[0].href);
  assert(!view(reader,[{...event,title:"Replacement"}])!.updates[0].href);
  assert(!JSON.stringify(view(reader)).includes(owner.id));
  const target = {target:item.id};
  deny(owner,"flag",target,"restricted");
  deny(other,"flag",target,"restricted");
  deny(reader,"withdraw",target,"restricted");
  deny(mod,"remove",target,"restricted");
  change(reader,"flag",target);
  change(reader,"flag",target);
  assert(view(reader)!.updates[0].flagged);
  assert(!view(owner)!.updates[0].flagged);
  assert(!flaggedUpdates(board,reader).length);
  assert(!flaggedUpdates(board,null).length);
  assert.equal(flaggedUpdates(board,mod).length,1);
  assert(!JSON.stringify(flaggedUpdates(board,mod)).includes(reader.id));
  const draft = prepare({title:"Another private draft"});
  assert(!JSON.stringify(flaggedUpdates(board,mod)).includes("Another private draft"));
  change(mod,"remove",target);
  assert.equal(view(reader)!.unread,0);
  deny(reader,"read",target,"stale");
  manage(owner,"leave");
  assert(view(reader)!.owner && !view(reader)!.draft);
  deny(owner,"publish",draft,"restricted");
  deny(reader,"publish",draft,"stale");
  manage(owner,"join");
  assert(!view(owner));
  assert.equal(group.requests[0].user,owner.id);
  manage(reader,"approve",{request:group.requests[0].id});
  assert(!view(owner)!.owner);
}

{
  const {group,view,change,deny,prepare,manage} = sample();
  for (const fields of [{title:"ab"}, {body:""}, {title:"hidden\u202evalue"}, {kind:"discussion"}, {kind:"other"}]) {
    deny(owner,"draft",{...message,...fields,revision:""},"invalid");
  }
  deny(owner,"draft",{...message,source:"/account",revision:""},"unavailable");
  deny(owner,"draft",{...message,kind:"vote",revision:""},"unavailable");
  change(owner,"discard",prepare());
  assert(!view(owner)!.draft);
  assert(!view(reader)!.unread);
  change(owner,"publish",prepare());
  deny(owner,"publish",prepare(),"duplicate");
  const first = view(reader)!.updates[0];
  change(owner,"publish",prepare({source:"",kind:"news",title:"A group update"}));
  const next = view(reader)!.updates[0];
  assert.equal(view(reader)!.unread,2);
  deny(reader,"read-all",{target:[first.id,"unknown"]},"stale");
  deny(reader,"read-all",{target:Array(121).fill(first.id)},"invalid");
  change(reader,"read-all",{target:[first.id]});
  assert.equal(view(reader)!.unread,1);
  change(reader,"read",{target:next.id});
  assert.equal(view(reader)!.unread,0);
  change(owner,"withdraw",{target:first.id});
  assert(!view(reader)!.updates.some(u => u.id === first.id));
  const revision = view(reader)!.revision;
  deny(reader,"preferences",{revision,enabled:["news","other"]},"invalid");
  change(reader,"preferences",{revision,enabled:["news"],muted:"on"});
  deny(reader,"preferences",{revision,enabled:["vote"]},"stale");
  assert(view(reader)!.muted);
  assert(!view(reader)!.updates.some(u => u.notify));
  assert(!view(owner)!.muted);
  assert.deepEqual(view(reader)!.enabled,["news"]);
  manage(reader,"leave");
  assert(!view(reader));
  assert(!group.alerts?.members?.some(m=>m.id === reader.id));
  manage(reader,"join");
  assert.deepEqual(view(reader)!.enabled,kinds);
  assert(!view(reader)!.muted);
  deny(reader,"preferences",{revision,enabled:["event"]},"stale");
  manage(reader,"flag-group");
  manage(mod,"hide-group");
  assert(!group.alerts && !view(reader) && !view(owner));
}

{
  const {board,group,view,change,deny,manage} = sample();
  manage(owner,"create-topic",{question:"Which public road is best?"});
  manage(owner,"create-topic",{question:"Which bus route is best?",audience:group.id});
  const topic = board.topics[0];
  manage(owner,"comment",{topic:topic.id,text:"A member contribution"});
  assert.equal(view(reader)!.unread,2);
  assert.equal(view(owner)!.unread,0);
  assert(view(reader)!.updates.some(row => row.href?.endsWith("#reply-"+board.replies[0].id)));
  assert(!JSON.stringify(view(reader)).includes("public road"));
  const older = board.replies[0];
  delete older.groupAlert;
  delete topic.groupAlert;
  assert.equal(view(reader)!.unread,0);
  manage(owner,"comment",{topic:topic.id,text:"A later contribution"});
  assert.equal(view(reader)!.unread,1);
  change(reader,"preferences",{revision:view(reader)!.revision,enabled:["event"]});
  assert.equal(view(reader)!.unread,0);
  assert(!view(reader)!.updates.some(u => u.notify));
  deny(reader,"flag",{target:view(reader)!.updates[0].id},"unavailable");
  manage(owner,"remove",{topic:topic.id,target:board.replies[0].id});
  assert(!JSON.stringify(view(reader)).includes("A later contribution"));
  manage(reader,"leave");
  assert.equal(view(reader),null);
}

{
  const {view,change,deny,prepare} = sample();
  const old = {revision:""};
  deny(owner,"keywords",{...old,keywords:"a, b"},"invalid");
  deny(owner,"keywords",{...old,keywords:"Transit, transit!"},"duplicate");
  deny(owner,"keywords",{...old,keywords:"public, library, transit, vote, petition, schools"},"invalid");
  change(owner,"keywords",{...old,keywords:"  Transit,    new   rail "});
  deny(owner,"keywords",{...old,keywords:"schools"},"stale");
  assert.deepEqual(view(reader)!.keywords,["Transit","new rail"]);
  const sources = [...catalog, {...event,id:"old",date:day(-3)}, {...event,id:"far",date:day(40)},
    {...news,id:"old-news",date:day(-45)}, {...vote,id:"bad",href:"/auth?next=abc"},
    {...decision,id:"before",date:day(2)}, {...petition,id:"substring",title:"Transitional item"},
    {...news,id:"alien",href:"https://example.invalid"}];
  assert.equal(view(reader,sources)!.unread,5);
  assert(view(reader,sources)!.updates.every(u => u.origin==="automatic" && !u.canFlag && !u.canRemove));
  change(owner,"publish",prepare());
  assert.equal(view(reader)!.updates.filter(u => u.kind === "event").length,1);
  assert.equal(view(reader)!.updates.find(u => u.kind === "event")!.origin,"organizer");
  change(reader,"preferences",{revision:view(reader)!.revision,enabled:["vote","decision"]});
  assert.equal(view(reader)!.unread,2);
  const all = view(reader)!.updates.filter(u => u.notify).map(u => u.id);
  change(reader,"read-all",{target:all});
  assert.equal(view(reader)!.unread,0);
  assert.equal(view(reader,[{...vote,title:"Revised transit proposal"}])!.unread,1);
  assert.equal(view(reader,[])!.unread,0);
  change(owner,"keywords",{revision:view(owner)!.keywordRevision,keywords:""});
  assert.equal(view(reader)!.updates.length,1);
}
{
  const {view,change,deny,prepare} = sample();
  for (let n=0;n<6;n++) change(owner,"publish",prepare({title:"Event number "+n}));
  deny(owner,"publish",prepare({title:"Event number 7"}),"limit");
  assert.equal(view(reader)!.unread,6);
}
console.log("Group update privacy, sources, revision checks, moderation, membership, topic matching and read state passed.");
