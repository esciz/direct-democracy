import { createHash } from "node:crypto";
import { isFeature, type Headline } from "./coverage";
import { carsonCenter } from "./featured";
import type { NewsEvidence } from "./evidence";
import {defaultRegion,sourceFor,type NewsRegion} from "./regions";

export function headlineId(item:Headline) {
  if (isFeature(item)) return carsonCenter.slug;
  return "civic-news-"+createHash("sha256").update(item.sourceUrl).digest("hex").slice(0,24);
}

const policies = [
  { pattern:/\bdata cent(?:er|re)s?\b/i, topic:"data center proposals", reason:"Utility demand and who pays for upgrades" },
  { pattern:/\b(?:housing|subdivision|zone change|rezoning|zoning|annexation|land use|special use permit)\b/i,
    topic:"land use changes", reason:"Housing, growth or land use" },
  { pattern:/\b(?:budget|tax(?:es)?|bond measure|incentives?|procurement|contracts?|public spending|grants?|abatements?)\b/i,
    topic:"local spending and taxes", reason:"Public funds, taxes or contract terms" },
  { pattern:/\b(?:water|sewer|power grid|utilities|electricity|wastewater|utility|transit)\b/i,
    topic:"local utility and infrastructure plans", reason:"Public services and infrastructure costs" },
  { pattern:/\b(?:ordinance|ballot measure|public hearing|regulations?|legislation|moratorium|school closures?)s?\b/i,
    topic:"the proposed policy", reason:"A rule or public hearing could affect residents" },
];
const proposals:Record<string,[string,string,string,string]>={
  "data center proposals":["Should developers cover all local utility upgrades required by a new data center?","Developers pay for required upgrades","Share costs for public improvements","How would each approach affect existing customers and other users of the infrastructure?"],
  "land use changes":["Should Carson City require a public infrastructure assessment before changing land use?","Require a separate assessment","Rely on the current planning process","What impacts on housing, traffic and public services should decision makers weigh?"],
  "local spending and taxes":["Should Carson City publish a project cost breakdown before committing public funds?","Publish an advance cost breakdown","Use existing financial disclosures","Which costs, alternatives and expected benefits should residents be able to compare?"],
  "local utility and infrastructure plans":["Should Carson City ask for a public comparison of alternatives before expanding utility service?","Compare options in a public review","Use existing project reviews","How should the city weigh reliability, rates and the cost of delaying improvements?"],
  "the proposed policy":["Should Carson City allow another round of public input before acting on this issue?","Add a public comment period","Keep the existing process","Whose views are already represented, what is missing and what would a delay cost?"],
};
const topics:Record<Headline["category"],string> = {
  Development:"local development", Labor:"local jobs and wages", Infrastructure:"public works",
  Government:"local policy", "Public health":"public health", Business:"economic development",
};

export function isRoutineUpdate(item:Headline) {
  return /\b(?:road report|unchanged|inspection results?|health inspections?|weekly update|detours?|closure schedule|election results?)\b/i.test(item.title);
}

// This runs on each refresh. The queue repeats it with the newest government
// records when opened. It never produces public positions, scores or votes.
export function screen(item:Headline, evidence:NewsEvidence[]=[],region:NewsRegion=defaultRegion) {
  const pattern=policies.find(p=>p.pattern.test(item.title));
  const choice=/\b(?:propos(?:e[sd]?|al[s]?|ing)|considers?|weighs?|votes? on|plans? for|debates?|seeks? approval|asks? for|would|rate (?:hike|increase)|cuts?|expansion)\b/i.test(item.title);
  const routine=isRoutineUpdate(item);
  const decision=evidence.some(e=>e.kind==="decision");
  const agenda=evidence.some(e=>e.kind==="agenda");
  const funds=evidence.some(e=>e.kind==="payment"||e.kind==="authorization");
  const reasons = [
    ...(agenda?["An upcoming agenda item matches this story"]:[]),
    ...(decision?["An official account confirms a decision"]:[]),
    ...(funds?["Reviewed spending records match this story"]:[]),
    ...(pattern?[pattern.reason]:[]),
    ...(choice?["The headline describes a possible change"]:[]),
  ];
  const suggested = !isFeature(item) && (agenda || decision || funds || ((!routine || choice) && Boolean(pattern || choice)));
  const topic=pattern?.topic ?? topics[item.category];
  const [question,sideA,sideB,context]=proposals[topic]??[
    "Should Carson City require a public impact report on "+topic+"?",
    "Require a public impact report","Use existing oversight",
    "Which costs and benefits should residents be able to check, and what information is already available?",
  ];
  return {
    suggested,
    priority:(agenda?8:0)+(decision?4:0)+(funds?4:0)+(choice?2:0)+(pattern?1:0),
    reasons:suggested ? reasons : [isFeature(item)?"Previously reviewed by the site":routine?"A routine report or status update":"No clear public decision identified"],
    draft:{question:question.replace("Carson City",region.name),sideA,sideB,context:(sourceFor(item,region)?.publisher??"The source")+" reports on "+topic+". "+context},
  };
}
