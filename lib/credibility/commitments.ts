import type { Commitment } from "./compare";
import type { OfficeIdentity } from "../officials/office-identity";

// The person, office, dates and meaning of the comparison are reviewed together.
// Do not regenerate the pinned vote signatures on a routine source refresh.
const bagwell = { id:"current-official-818378e0f1978802", name:"Lori Bagwell", officeTitle:"Mayor", jurisdictionName:"Carson City" };
const white = { id:"current-official-ff8eceeefa9a4051", name:"Maurice White", officeTitle:"Supervisor, Ward 2", jurisdictionName:"Carson City" };
const schuette = { id:"current-official-0fba08250daa4442", name:"Lisa Schuette", officeTitle:"Supervisor, Ward 4", jurisdictionName:"Carson City" };
const hill = { id:"current-official-41f8d7bea1b0e44a", name:"Alexis Hill", officeTitle:"District 1, Commissioner", jurisdictionName:"Washoe County" };
export const governor: OfficeIdentity = { id:"cmpzxd2dg00bwln07u0piv5yw", name:"Joe Lombardo", officeTitle:"Governor of Nevada", jurisdictionName:"Nevada" };
const platform = "https://www.loribagwell.com/platform/";
const schools = "https://www.joelombardofornv.com/lombardo-calls-for-improvements-to-nevadas-failing-education-system";
const election = "https://thenevadaindependent.com/article/election-preview-open-seats-for-carson-city-mayor-and-supervisor-roles-attract-candidates-looking-to-address-infrastructure-budget";
const earlier = { from:"2021-01-01", through:"2028-12-31", period:"2020 campaign · also tracks the term after 2024 reelection" };
const current = { from:"2025-01-01", through:"2028-12-31", period:"2024 campaign · subsequent term" };
const nevada = { official: governor, from:"2023-01-02", through:"2026-12-31", period:"2022 campaign · first term", votes:[] };
const school = { ...nevada, source:schools, publisher:"Campaign education plan", date:"2022-09-06" };
function vote(id: string, fingerprint: string, direction: "supports" | "context" = "supports") {
  return { id, fingerprint, direction };
}

export const commitments: Commitment[] = [
  {
    id:"roads", official:bagwell, title:"Give voters a say on road funding", type:"Promise", date:"2024-03-05",
    period:"2024 reelection campaign · sitting mayor", from:"2024-03-06", through:"2024-11-05",
    text:"Bagwell said the city would put one or more ways to fund road repairs on the November ballot.",
    source:platform, publisher:"Campaign platform · Roads", votes:[],
    events:[
      { date:"2024-04-18", kind:"Roll call", title:"Voted Yes to place two road taxes on the ballot",
        source:"https://carsoncity.granicus.com/DocumentViewer.php?file=carsoncity_da215daef50456fbbf68acaff7663f95.pdf&view=1#page=15",
        detail:"Item 30.a · p. 15 · Approved 5–0. The board placed sales and vehicle tax proposals before voters.", direction:"supports" },
      { date:"2024-11-05", kind:"Outcome", title:"Both measures reached voters. Both lost.",
        source:"https://d3n9y02raazwpg.cloudfront.net/carsoncity/606858fb-9acd-11ef-ab4b-005056a89546-395ad23b-967a-4108-90e3-d31ee6d342b3-1731698656.pdf#page=16",
        detail:"Nov. 15 canvass packet, p. 16. Question 1 received 32.41% Yes and Question 2 received 30.92% Yes.", direction:"delivered" },
    ],
    interpretation:"Bagwell followed through on offering voters a choice. Neither measure won approval, so these proposals raised no new road revenue.",
  },
  {
    id:"quill", official:bagwell, ...current, title:"Rehabilitate the Quill water plant", type:"Priority", date:"2024-10-16",
    source:"https://www.carsonnow.org/10/16/2024/carson-city-forums-mayoral-candidates-discuss-roads-affordable-housing-sustainability-and-more",
    publisher:"Carson Now · forum coverage", text:"Bagwell identified the Quill plant rehabilitation as a priority for clean drinking water.",
    votes:[vote("carson-2943-4","972562ea5e8ce784c481dbd0884a44fdf840a712971986e2ef7b36f4715d86a7"), vote("carson-2943-5","9b56763e91065b68ef6ba19f2b6656d1d2a0287147ddc615b1ab2fe542dfe1ed"), vote("carson-2943-6","d4873488dd4ca8a53081566b8c3d996ad3a895e69ecdf8bb858e4100340e55fc")],
    topics:[/\bquill\b.*\b(?:water|treatment|plant)\b/i],
    interpretation:"Three votes advanced the project. The contingency increase authorized funds. These votes alone cannot establish final costs, completion or water quality.",
  },
  {
    id:"west-hills", official:hill, ...current, title:"Expand youth mental health care at West Hills", type:"Priority", date:"2024-10-11",
    text:"A reelection interview with Hill described a plan for 92 beds for children and teens at the former West Hills Hospital.",
    source:"https://www.kolotv.com/2024/10/11/alexis-hill-seeks-second-term-washoe-county-commission/", publisher:"KOLO · campaign interview",
    topics:[/\b(?:west hills hospital|washoe behavioral health center|wbhc)\b/i],
    votes:[vote("washoe-26-0113","0c96a39c6f082a07425c033d68c38516a9997b33db790530fc0679d5d43e1c68","context")],
    events:[{ date:"2025-09-11", source:"https://washoelife.washoecounty.gov/uncategorized/washoe-county-to-begin-demolition-and-construction-on-washoe-behavioral-health-center/",
      title:"County plans about 70 beds", detail:"Washoe County described a smaller planned capacity and a projected opening in late 2027.", kind:"Implementation", direction:"context" }],
    interpretation:"Hill seconded the remodel motion. The minutes record the board total without assigning her a vote. The two bed counts are projections. The records leave actual capacity and the reason for the change open.",
  },
  {
    id:"flooding", official:white, ...earlier, title:"Address flooding in Carson City", type:"Promise", date:"2020-06-05",
    source:election, publisher:"The Nevada Independent · campaign coverage", text:"White said he would address flooding if elected to the Board of Supervisors.",
    votes:[vote("carson-2907-14","4d5b0de2ad2f1795a0f74753b819e0072e7b5fc5d57e0220a7c427278e9344ce","context")], topics:[/\bflood (?:protection|control|mitigation)\b/i],
    interpretation:"White voted against this agreement. It bundled flood protection at the treatment plant with work at Moffat Open Space. The vote cannot tell us why he opposed the package or settle the wider pledge.",
  },
  {
    id:"outreach", official:white, ...earlier, title:"Expand mental health outreach", type:"Promise", date:"2020-10-16",
    source:"https://www.kunr.org/politics-and-policy/2020-10-16/kunr-2020-voter-guide-carson-city-board-of-supervisors-ward-2", publisher:"KUNR · candidate response",
    text:"White proposed adding staff and services to the Mobile Outreach Safety Team (MOST) and the FASTT program.",
    votes:[vote("carson-2938-4","3b059593a3b50aa19b8f75a39b9aeaf552c4440c3d9f78e398a8649276c707c4")], topics:[/\b(?:FASTT|mobile outreach safety team|forensic assessment services triage team)\b/i],
    interpretation:"White seconded and backed a grant request that included an 18-month manager for MOST (minutes, pp. 5–7). A request leaves the award, hiring and FASTT expansion unconfirmed.",
  },
  {
    id:"parks", official:schuette, ...earlier, title:"Protect recreation and the arts", type:"Promise", date:"2020-02-20",
    text:"Schuette pledged to preserve residents’ quality of life through recreation and the arts.",
    publisher:"Carson Now · campaign announcement", source:"https://www.carsonnow.org/02/20/2020/lisa-schuette-run-carson-city-supervisor-ward-4",
    topics:[/\b(?:cultural commission|sunset park playground|mills park|east lompa ranch dog parks|centennial park)\b/i],
    votes:[vote("carson-2872-3","e38945f1c2f6e4676ced95f50a99efc3aedd88d6efefd90e27b03d562c33bdc7"),vote("carson-2872-9","537777288aeeb36ffaca2b9c0148b59c9dd2794fb3df44c2f99ff677d9a7f53b"),vote("carson-2907-13","9c1a1e8348e881b9d30d218ef47daaf6c80502358809b8d42d4401d91a15ac44"),vote("carson-2938-6","28ac32ad002e8e2d4e50a8dc7c013cbda659c73c7e55c89d9342185362f55f78"),
      vote("carson-2907-10","01c33642da21ea8f8da5f65070eb9b4893fde3e0925bff5582b34ce67a2d8077","context"),vote("carson-2912-6","cea11e8a8f873502ae2eda18be734b83aca1ed976581ec6e554b24af536bf38e","context")],
    interpretation:"Schuette moved four recreation proposals. She also voted to dissolve the Cultural Commission. The governance change alone does not tell us whether arts programming increased or decreased.",
  },
  {
    id:"tennis", official:bagwell, ...current, from:"2024-03-06", period:"2024 reelection campaign · includes work as sitting mayor",
    title:"Work on tennis courts at Centennial Park", type:"Promise", date:"2024-03-05",
    source:platform, publisher:"Campaign platform · Recreation and open space",
    text:"Bagwell said the city would work on the tennis courts at Centennial Park.",
    votes:[], topics:[/(?=.*\btennis\b)(?=.*\bcentennial park\b)/i],
    events:[{ date:"2024-09-05", kind:"Roll call", title:"Voted Yes on a consent package that included the courts", direction:"supports",
      detail:"The board approved the package 5–0 (p. 2). Item 12.e (p. 4) awarded a construction contract up to $1,647,025.60. No separate vote was recorded for the courts.",
      source:"https://carsoncity.granicus.com/MinutesViewer.php?view_id=2&clip_id=2513&doc_id=0bc9b8c4-81db-11ef-ab4b-005056a89546#page=2" },
      { date:"2025-07-13", kind:"Outcome", title:"All eight courts reopened", direction:"delivered",
      detail:"The city reported that the renovations were complete and all eight courts were open for public use.",
      source:"https://www.carsonnow.org/07/13/2025/tennis-court-renovations-completed-at-carson-citys-centennial-park" }],
    interpretation:"The city delivered the renovation. The project was already planned before this platform update and relied on multiple funders. The result cannot be credited to one person.",
  },
  {
    id:"identification", ...nevada, title:"Require voter identification", type:"Promise", date:"2021-07-18",
    source:"https://bloximages.newyork1.vip.townnews.com/2news.com/content/tncms/assets/v3/editorial/d/67/d6724116-0551-11ee-a793-8ff26da96521/6480b2fa48700.pdf.pdf#page=52",
    publisher:"Campaign graphic · exhibit 9, p. 52", text:"Lombardo pledged to pass a voter identification requirement.",
    events:[
      { date:"2023-03-27", kind:"Proposal", direction:"supports", title:"Governor’s office sought an ID requirement",
        detail:"A Senate committee introduced SB 405 on behalf of the governor’s office. It addressed identification for voting in person and by mail.",
        source:"https://archive.leg.state.nv.us/Session/82nd2023/Bills/SB/SB405.pdf" },
      { date:"2025-06-12", kind:"Veto", direction:"opposes", title:"Vetoed a different ID bill",
        detail:"AB 499 included in-person photo ID. Lombardo’s veto letter reaffirmed support for ID and objected to differences in verification and drop-box rules.",
        source:"https://www.gov.nv.gov/siteassets/content/executive-actions/vetos/2025_-_AB499.pdf" },
    ],
    interpretation:"The governor backed one approach and blocked another. The bills differed. These actions alone cannot establish a change of position. The separate ballot initiative falls outside this comparison.",
  },
  {
    id:"discipline", ...school, title:"Change school discipline rules", type:"Promise",
    text:"Lombardo said he would work with legislators to reverse the changes AB 168 made to Nevada’s school discipline statute.",
    events:[{ date:"2023-05-31", kind:"Law", direction:"supports", title:"Approved AB 330",
      detail:"Chapter 150, section 10 changed the same statute, NRS 392.466, including when schools can suspend or expel pupils for attacks on employees.",
      source:"https://www.leg.state.nv.us/Division/Legal/LawLibrary/Statutes/82nd2023/Stats202307.html#Stats202307_CH150" }],
    interpretation:"The law changed the specific rules Lombardo identified. A full reversal of the earlier changes and any effect on student safety would need separate evidence.",
  },
  {
    id:"audits", ...school, title:"Make school spending easier to scrutinize", type:"Promise",
    text:"Lombardo said he would add financial oversight so families and taxpayers could see how effectively schools spend public money.",
    events:[
      { date:"2023-02-03", kind:"Implementation", direction:"supports", title:"Ordered a review of school audits",
        detail:"Executive Order 2023-005 directed state auditors to examine the 2022 audits for all 17 school districts and the charter school authority.",
        source:"https://www.gov.nv.gov/executive-actions/executive-orders/2023-executive-orders/eo-2023-005---order-directing-the-governors-finance-office-division-of-internal-audits-to-review-nevadas-17-public-school-districts-and-the-state-public-charter-school-authority/" },
      { date:"2023-12-29", kind:"Outcome", direction:"context", title:"State auditors delivered the report",
        detail:"The Division of Internal Audits identified oversight gaps and recommended changes.", source:"https://www.budget.nv.gov/siteassets/iaudits/about/auditrpts/4A_-_EO_2023-005_Audit_Report_2.pdf" },
    ],
    interpretation:"The review took place. Establishing whether districts implemented the recommendations or spent money more effectively requires follow-up.",
  },
];
