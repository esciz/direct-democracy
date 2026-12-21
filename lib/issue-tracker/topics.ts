import {regionFor} from "../news/regions";

export type Topic = {
  id:string; communityId:string; title:string; question:string;
  terms:readonly string[]; caseIds:readonly string[];
};

// A text hit can surface a headline or docket. Only explicit case IDs can
// attach a financial trail. Keep the ID stable for existing followers.
export const topics:readonly Topic[]=[
  {id:"carson-data-centers",communityId:"carson-city",title:"Data centers and utility costs",
    question:"How much water and power would eBay’s project use, and who would pay for upgrades?",
    terms:["data center","data centers","data centre","data centres","MPR-2026-0075","8013 US 50 East"],caseIds:[]},
  {id:"washoe-surveillance",communityId:"washoe-county",title:"Axon and surveillance contracts",
    question:"What did Washoe approve, who can access the data, and what has the county actually paid?",
    terms:["Axon","body worn camera","body worn cameras","surveillance contract","surveillance technology","24-0783"],caseIds:["axon"]},
  {id:"carson-water-treatment",communityId:"carson-city",title:"Water treatment spending",
    question:"Why do two city checks exceed the amount recorded in the minutes by $3,000?",
    terms:["Solenis","Quill water plant","Quill water treatment plant","water treatment chemicals"],caseIds:["solenis"]},
  {id:"washoe-road-and-sewer",communityId:"washoe-county",title:"Road repairs and sewer work",
    question:"How do the county’s approvals and spending compare with Sierra Nevada Construction’s contracts?",
    terms:["Sierra Nevada Construction","Pleasant Valley sewer","26-0349","26-0351","26-0352"],caseIds:["snc"]},
  {id:"carson-sheriff-events",communityId:"carson-city",title:"Sheriff’s events at Casino Fandango",
    question:"Which bills did the board ratify, and what campaign support was reported under the same name?",
    terms:["Casino Fandango"],caseIds:["casino-fandango"]},
  {id:"washoe-youth-health",communityId:"washoe-county",title:"Children’s Behavioral Health Center",
    question:"What work did the county approve for the remodel, and which costs can residents verify?",
    terms:["Children’s Behavioral Health Center","Plenium Builders","26-0113"],caseIds:["plenium"]},
  {id:"carson-carmine-street",communityId:"carson-city",title:"Carmine Street rehabilitation",
    question:"How much of the revised engineering budget has the city spent?",
    terms:["Carmine Street","25300205"],caseIds:["lumos"]},
  {id:"washoe-riverbend",communityId:"washoe-county",title:"Riverbend Trailhead",
    question:"How does the cost of the trailhead compare with the amount commissioners authorized?",
    terms:["Riverbend Trailhead","25-0042"],caseIds:["lepori"]},
  {id:"carson-landfill",communityId:"carson-city",title:"Landfill expansion",
    question:"Which engineering costs can be linked to the city’s expansion contract?",
    terms:["landfill expansion","25300120"],caseIds:["scs-engineers"]},
  {id:"washoe-elevators",communityId:"washoe-county",title:"County elevator maintenance",
    question:"Which service invoices can be tied to a payment?",
    terms:["elevator maintenance","elevator service"],caseIds:["kone"]},
  {id:"carson-landscaping",communityId:"carson-city",title:"South Carson Street landscaping",
    question:"How much of the adjusted landscaping budget went to this project?",
    terms:["South Carson Street landscaping","25300016"],caseIds:["sunstate"]},
  {id:"carson-software",communityId:"carson-city",title:"City software support",
    question:"How does the payment for Tyler Technologies compare with the board’s spending limit?",
    terms:["Tyler Technologies","CI100-00252376"],caseIds:["tyler-technologies"]},
];

export const topicById=(id:string)=>topics.find(t=>t.id===id);
export const topicHref=(topic:Topic)=>"/issues/tracker/"+topic.id+"?communityId="+encodeURIComponent(topic.communityId);
export const trackerHref=(community?:string)=>"/issues/tracker"+(community?"?communityId="+encodeURIComponent(community):"");
export const communityName=(t:Topic)=>regionFor(t.communityId)?.name??t.communityId;
const words=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/['’]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function matchesTopic(t:Topic,text:string) {
  const normalized=" "+words(text)+" ";
  return t.terms.some(term=>{
    if (/^(?:[A-Z]+\d*-)?\d+(?:-\d+)*$/.test(term)) return new RegExp("(?<![\\p{L}\\p{N}.$/-])"+term+"(?![\\p{L}\\p{N}/-]|[.,]\\d)","iu").test(text);
    return words(term)!=="" && normalized.includes(" "+words(term)+" ");
  });
}
export const topicsFor=(communityId:string,text:string)=>topics.filter(t=>t.communityId===communityId && matchesTopic(t,text));
export const topicForCase=(communityId:string,id:string)=>topics.find(t=>t.communityId===communityId && t.caseIds.includes(id));
