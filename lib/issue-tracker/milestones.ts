import {axonAgenda} from "../meeting-watch/evidence";
import {carsonCenter} from "../news/featured";
import type {Entry} from "./timeline";

// Source-specific facts that cannot safely be inferred from a headline.
// Distinct parties at the same address and distinct contract terms stay separate.
export const milestones:Partial<Record<string,{context:string;open:string[];entries:Entry[]}>>={
  "carson-data-centers":{
    context:"eBay describes a cooling loop that recirculates fluid. The proposal still raises questions about water for other uses and the cost of public infrastructure.",
    open:["Which permits has the city issued?","Who will pay for water, sewer and power upgrades? No reviewed payment or campaign filing is linked to this project."],
    entries:[
      {kind:"proposal",day:"2026-12-18",title:"eBay announces its plans for a data center",
        detail:"The company says it would help fund a municipal water tank. Its announcement does not document a payment or a permit.",
        sources:[{url:carsonCenter.primaryUrl,label:"Company announcement"}]},
      {kind:"proposal",day:null,title:"A preliminary review names Ellis Partners",
        detail:"Carson Now identifies 8013 US 50 East as the site. The city’s review at that address names Ellis Partners. The shared address alone does not show which approvals eBay holds.",
        reference:"MPR-2026-0075",
        sources:[{label:"City project review",url:"https://carsoncitynv-energovweb.tylerhost.net/apps/selfservice/#/plan/647e2e42-bc98-42f1-9835-97e092b1660c"},{label:"Carson Now",url:carsonCenter.sourceUrl}]},
    ]},
  "washoe-surveillance":{
    context:"Washoe County reported approving an eight-year Axon extension. The December 15 agenda proposed $34,880,627.22 for March 2027 through February 2035, an increase of $8,427,825.22 over the remaining balance. Earlier invoices cover earlier agreements.",
    open:["Do the signed terms match the proposal? Item 9 describes $7,571,382.12 for drone capabilities to be paid directly through private contributions from the Sheriff’s Office Honorary Deputies Association. We still need the signed amendment, named votes and payment records."],
    entries:[{kind:"decision",day:"2026-12-15",title:"Commissioners approve a second Axon amendment",
      detail:"Washoe County reports that the board extended its public safety technology agreement. Commissioner Alexis Hill raised privacy concerns. Her comments do not establish her vote.",
      href:"/events/meeting-washoe-county-commission-legistar-1347930?communityId=washoe-county",action:"Meeting record",
      sources:[{label:"Agenda item 9 · Proposed costs",url:axonAgenda.item},{label:"County announcement",url:"https://washoelife.washoecounty.gov/washoe-county/top-headlines-from-the-board-of-county-commissioners-meeting-20-41/"}]}]},
  "carson-water-treatment":{
    context:"The plant decisions and the Solenis chemical order are separate water treatment records. The plant votes do not resolve the difference in the July figures.",
    open:[],entries:[]},
};
