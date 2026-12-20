import assert from "node:assert/strict";
import { applyGroupUpdate, groupUpdates } from "../lib/organizing/updates";
import type { CampaignRecords } from "../lib/organizing/campaign-records";
import type { CivicSource } from "../lib/organizing/sources";
import { emptyBoard, type Actor } from "../lib/participation/forum";

const owner: Actor = { id:"private-creator",moderator:false };
const reader: Actor = { id:"private-member",moderator:false };
const at = "2031-05-02T16:00:00.000Z";
const now = Date.parse(at)+86400000;
const board=emptyBoard();
const item={
  id:"crossings",title:"Walk to school",goal:"Ask for protected routes.",date:at,author:owner.id,
  updatedAt:at,updatedBy:owner.id,revision:"one",meeting:"meeting",meetingDate:"2031-05-03",
  target:50,flags:[],supporters:[reader.id],signatures:[],rsvps:[],
};
board.groups.push({ id:"school", date:at,author:owner.id,name:"Families",purpose:"A safer walk",
  approval:false, flags:[], members:[owner.id,reader.id],requests:[],campaigns:[item] });
const event:CivicSource={id:"meeting",kind:"event",href:"/events/meeting",date:"2031-05-03",title:"Board meeting",detail:"Notice"};
const call:CivicSource={...event,kind:"decision",id:"crossing",href:"/decisions/rollcall-crossing"};
const matches:CivicSource[]=[];
const records:CampaignRecords={events:[event],decisions:matches,resolve:()=>({
  matches,choices:matches,decision:null,event,upcoming:true,changed:event.date!==item.meetingDate,
})};
const view=(actor:Actor=reader)=>groupUpdates(board,actor,"school","reno",[],now,records)!;
function change(action:string, fields:Record<string,string>){
  const form=new FormData();
  for (const [key,value] of Object.entries({action,group:"school",...fields})) form.set(key,value);
  applyGroupUpdate(board,reader,form,"reno",[],now,records);
}
assert.equal(view(owner).unread,0);
assert.equal(view().unread,1);
assert.equal(view().updates[0].href,"/groups?communityId=reno&group=school&campaign=crossings");
assert(!JSON.stringify(view()).includes("private-"));
assert.equal(view({id:"guest",moderator:false}),null);
const original=view().updates[0].id;
change("read",{target:original});
assert.equal(view().unread,0);
item.supporters.push(owner.id);
assert.equal(view().unread,0);
matches.push(call);
assert.equal(view().unread,1);
const record=view().updates.find(u=>u.origin==="record")!;
change("read",{target:record.id});
assert.equal(view().unread,0);
matches.pop();
assert(!view().updates.some(u=>u.id===record.id));
board.groups[0].alerts!.members![0].joined = now;
event.date="2031-05-04";
assert.equal(view().unread,1);
assert.match(view().updates.find(u=>u.origin==="record")!.body,/2031-05-04/);
item.revision="two";
item.updatedAt=new Date(now).toISOString();
assert.equal(view().unread,2);
assert(!view().updates.some(u=>u.id===original));
change("preferences",{enabled:"decision",revision:view().revision});
assert.equal(view().unread,0);
assert.equal(view().updates.length,2);
board.groups[0].campaigns=[];
assert.equal(view().updates.length,0);
console.log("Campaign alerts passed for private milestones, calendar changes, vote links, read state and preferences.");
