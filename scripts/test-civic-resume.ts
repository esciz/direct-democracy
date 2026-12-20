import assert from "node:assert/strict";
import { emptyBoard, square, updateBoard, type Actor } from "../lib/participation/forum";
import { publicDiscussions, orderedWork, discussionStatement } from "../lib/civic/project";
import { parseStatementPath, safeReturnPath, statementHref, statementId } from "../lib/statements/subject";

const place = { id: "sample-city", name: "Sample City" };
const author = { id: "speaker", moderator: false, publicName: "Public speaker" };
const board = emptyBoard();
const names = new Map([[author.id, author.publicName]]);
function run(actor: Actor, values: Record<string,string>) {
  const body = new FormData();
  for (const [key, val] of Object.entries(values)) body.set(key, val);
  return updateBoard(board, actor, body);
}
const read = () => publicDiscussions(board, place, names);
const create = { action: "create-topic", question: "Should the library add an evening shift?", context: "The library closes at six." };
const {topic} = run(author,create);
assert(topic);
const reply = { action:"comment", topic, text:"The public schedule shows a later closing time on Tuesdays." };
run(author,reply);
run(author,{action:"create-group",name:"Sample volunteers",purpose:"Work together on a library schedule."});
const groupId = board.groups[0].id;
const closed = run(author,{...create,audience:groupId,question:"Private group question?",context:"PRIVATE GROUP HOUR"});
run(author,{...reply,topic:closed.topic!,text:"PRIVATE GROUP MESSAGE"});
assert(!discussionStatement(place,author.publicName,board.topics[0],board.replies[0]));
assert(!discussionStatement(place,author.publicName,undefined,board.replies[0]));
assert(!discussionStatement(place,author.publicName,board.topics[1],board.replies[0]));
assert.equal(read().length,2);
const anonymous = { ...author,publicName:null };
const statement = { action:"comment",statement:"yes",topic:square,text:"The first weekend service begins at 8 a.m." };
assert.throws(()=>run(anonymous,statement));
assert.throws(()=>run(author,{...statement,topic}));
run(anonymous,{...reply,text:"PRIVATE BYLINE"});
run(author,statement);
assert.equal(read().length,3);
assert(!JSON.stringify(read()).includes("PRIVATE"));
assert.deepEqual(publicDiscussions(board,place,new Map()),[]);
const claim = read().find(item=>item.kind==="Statement")!.statement!;
const url = statementHref(claim);
assert.equal(parseStatementPath(url)?.id,statementId(claim));
assert(safeReturnPath(url));
assert(safeReturnPath("/citizens/user_1"));
assert(!safeReturnPath("//example.org"));
for (const bad of [url+"?next=/private",url+"/",url.replace("sample-city",".."),url.replace("sample-city","a%2Fb")]) {
  assert(!parseStatementPath(bad));
}
assert.notEqual(statementId(claim),statementId({...claim,text:"Revised schedule"}));
assert.notEqual(statementId(claim),statementId({...claim,authorId:"someone-else"}));
assert.notEqual(statementId(claim),statementId({...claim,source:"https://other.example/schedule"}));
assert.equal(orderedWork(read()).length,3);
run(author,{action:"remove",topic:square,target:board.replies[0].id});
assert.equal(read().length,2);
board.topics.find(t=>t.id===topic)!.groups.push(groupId);
assert.deepEqual(read(),[]);
console.log("Civic résumé updates, group privacy, attribution, statement identity and safe return paths passed.");
