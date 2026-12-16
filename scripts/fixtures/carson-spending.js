// Shared by the two offline entry points. Data is embedded, with no network
// activity until the reviewer opens a source.
const finance=data.spending, fy=finance.budget;
const cash2=v=>(v/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const usd=v=>v.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
const packetOn=day=>finance.packets.find(p=>p.day===day)?.url??data.rows.find(r=>r.day===day&&r.fiscal).fiscal.url;
const annual=(n,label,last)=>source(packetOn("2026-12-17"),label,n,last);
const june=(n,label)=>source(packetOn("2026-06-18"),label,n);
const rowOn=(md,number)=>data.rows.find(r=>r.day==="2026-"+md&&r.number===number);
const listingOn=md=>data.listings.find(r=>r.day==="2026-"+md);
const sources=(...args)=>'<div class="sources">'+args.join("")+'</div>';
const compare=pairs=>'<div class="compare">'+pairs.map(([key,value])=>'<div><small>'+esc(key)+'</small><strong>'+esc(value)+'</strong></div>').join("")+'</div>';
const disclosure=(title,body)=>'<details><summary>'+esc(title)+'</summary>'+body+'</details>';
const card=(title,label,badge,body)=>'<article class="record"><div class="top"><span class="caps">'+esc(label)+'</span>'+badge+'</div><h3>'+esc(title)+'</h3>'+body+'</article>';
const actionLink=r=>r?.motion?source(r.minutes.url,date(r.day)+" · "+r.number+" · "+r.motion.tally,r.motion.first,r.motion.last):"";
const fundTitle=v=>v.toLowerCase().replace(/\b[a-z]/g,x=>x.toUpperCase()).replace("Campo","CAMPO");
const variance=v=>v===0?"Even":usd(Math.abs(v))+(v>0?" below":" above");
const badges=v=>tag(variance(v),v<0?"warn":"");
const glance=v=>compare([["Final budget",usd(v.budget)],["Reported actual",usd(v.actual)],["Difference",variance(v.variance)]]);
function traceOf(l){
 const t=finance.traces.find(t=>t.listingId===l.id);
 if(!t)return "";
 return '<div class="doc"><b>'+esc(t.title)+'</b><p class="note">'+esc(t.note)+'</p>'+
  sources(...t.links.map(x=>source(x.url,x.label,x.page,x.last)),...t.items.map(id=>actionLink(byId.get(id))))+'</div>';
}
function amendmentLine(r){
 const a=r.amendment;
 return a?'<div class="doc">'+tag(a.difference?"Different budgets":"Budget confirmed",a.difference?"warn":"good")+
 '<p class="note">June amendment schedule · '+usd(a.budget)+'. '+(a.difference?"The year-end schedule is "+usd(Math.abs(a.difference))+(a.difference<0?" lower.":" higher."):"The year-end schedule shows the same amount.")+'</p>'+
 sources(june(a.page,"June schedule"),actionLink(rowOn("06-18","22.c")))+'</div>':"";
}
function fundCard(r){
 const basis=r.basis?r.basis+" · operating expenses":"Governmental · expenditures";
 const note=({
  363:"The city raised its original budget during the year. The largest difference was in general government, which finished $4,964,964 below its final budget.",
  367:"The June schedule is $65,000 higher on both the revenue and expenditure sides. The city expects some public safety and health grant expenses to carry into next year. The cause of the $65,000 change is still open.",
  393:"The city says it budgeted the annual subscription payment but missed a $4,742,209 capital budget adjustment for a ten-year software agreement. The accounts also record an equal financing source. The overage includes the accounting entry for the full term.",
  402:"CAMPO lists one expenditure line for services and supplies. It also appears in the combining statement.",
  412:"The schedule prints dashes for total expenditures. Other financing uses are shown separately.",
  414:"This comparison covers the Capital Projects Fund. It excludes enterprise capital purchases and other separate funds.",
  431:"Water Fund activity covers all projects for FY2026. The October Quill amendments fall in the next fiscal year."
 })[r.page];
 const lines=r.lines?disclosure("Original budget "+usd(r.original)+" · compare "+r.lines.length+" categories",
  r.lines.map(l=>'<div class="doc"><b>'+esc(l.label)+'</b> '+badges(l.variance)+compare([["Original",usd(l.original)],["Final",usd(l.budget)],["Actual",usd(l.actual)]])+'</div>').join("")):"";
 const cashflow=r.capital?'<div class="doc"><b>Cash paid for capital assets</b>'+glance(r.capital)+sources(annual(r.page+1,"Cash flows"))+'</div>':"";
 return card(fundTitle(r.name),basis,badges(r.variance),glance(r)+(note?'<p class="note">'+esc(note)+'</p>':"")+
  sources(annual(r.page,"Year-end schedule"),r.detail?annual(r.detail,"Original and final"): "",
   r.detail?annual(348,"City explanation"):"",r.page===393?annual(303,"City explanation")+annual(316,"Subscription",317):"",r.page===402?annual(383,"Cross-check"):"")+
  lines+cashflow+amendmentLine(r));
}
function vendorCard(v){
 const r=byId.get(v.rowId), count=v.checks.length;
 const note=v.disputed?"The $66,600 check matches one proposed annual fee. The written motion omits this item and the captions include it. The check cannot settle the vote.":
  v.expected?"The supplier and amount match the purchase authority. The register gives no purchase order or invoice to confirm the connection.":
  "These payments share a supplier and came after the meeting. They may cover other contracts or earlier work. No amount has been assigned to this contract.";
 const breakdown=v.checks.map(c=>'<div class="doc"><b>'+cash2(c.amountCents)+'</b> · '+date(c.issued)+' · #'+esc(c.id)+'<p class="note">'+
  (c.cleared?"Marked cleared "+date(c.cleared):"Uncleared when reported")+'</p>'+
  sources(source(packetOn(c.reportDay),"Register",c.page))+'</div>').join("");
 const evidence=v.vendor==="008305"?source(packetOn(r.day),"Supplier quote",102):v.vendor==="003906"?source(packetOn(r.day),"Staff report",309):"";
 return card(v.name,date(r.day)+" · "+r.number,tag(v.disputed?"Vote unresolved":v.expected?"Amount matches · unconfirmed":"Supplier only","warn"),
  '<p class="note">'+esc(v.payee)+' · Vendor '+esc(v.vendor)+'</p>'+
  compare([[v.disputed?"Proposed limit":"Approved limit",cash2(v.ceilingCents)],["Supplier cleared",cash2(v.clearedCents)],["Supplier uncleared",cash2(v.outstandingCents)]])+
  '<p>'+esc(note)+'</p>'+sources(actionLink(r),source(r.url,"Agenda"),r.fiscal?source(r.fiscal.url,"Staff report",r.fiscal.first,r.fiscal.last):"",evidence)+
  (count===1?breakdown:count?disclosure("See "+count+" supplier entries",breakdown):warn("No matching entry located. Contract spending is unknown."))+
  (v.disputed?clip(meetings.get(r.listingId).broadcast):""));
}
function periodCard(r){
 const row=byId.get(r.rowId),l=meetings.get(row.listingId),url=packetOn(r.day);
 const status=row.motion?"Ratification · "+row.motion.tally:l.draft?"Draft motion only":l.past?"Minutes pending":"Ratification pending";
 const table=compare([["Staff report · AP and wires",cash2(r.statedCents)],["Marked cleared",cash2(r.clearedCents)],["Outstanding, excluding voids",cash2(r.outstandingCents)]]);
 const refs=(p,label)=>sources(...p.map(n=>source(url,label,n)));
 const caveats=(r.voidCount?warn(r.voidCount+" void "+(r.voidCount===1?"entry":"entries")+" · "+cash2(r.voidCents)+" included in the printed uncleared total. Excluded from outstanding payments here.")+refs(r.voidPages,"Void"):"")+
  (r.earlyClearCount?warn(r.earlyClearCount+" clearance "+(r.earlyClearCount===1?"date precedes its check date.":"dates precede the check date.")+" The register status is preserved.")+refs(r.earlyClearPages,"Dates"):"")+
  (r.postdatedCount?warn(r.postdatedCount+" entries have dates after this report was generated.")+refs(r.postdatedPages,"Dates"):"");
 const pay=r.payroll.map(w=>'<div class="doc">'+date(w.date)+' · '+esc(w.kind)+' · <b>'+cash2(w.amountCents)+'</b> '+source(url,"Total",w.page)+'</div>').join("");
 return card(date(r.start)+" – "+date(r.end),date(r.day)+" · item "+row.number,tag(status,row.motion?"good":"warn"),table+
  '<p class="note">'+r.count+' entries · Register generated '+date(r.generated)+'. '+(r.statedCents===r.totalCents?"Both register columns sum to the staff figure.":"Register total "+cash2(r.totalCents)+" differs from staff.")+'</p>'+
  sources(source(url,"Staff report",r.staff),source(url,"Entries",r.first,r.last-1),source(url,"Totals",r.last),actionLink(row),
   l.draft?source(l.draft.url,"Draft consent",12,13):"")+caveats+
  '<div class="doc"><b>Payroll · '+cash2(r.payrollCents)+'</b><p class="note">Checks plus deposits, reported separately. '+
  (r.payrollCents===r.payrollStatedCents?"The warrant totals agree with staff.":"Staff printed $"+esc(r.payrollRaw)+". The amount above comes from the attached warrant totals.")+'</p>'+
  (r.outside.length?warn("Payroll dated "+r.outside.map(date).join(", ")+" falls outside the stated period."):"")+
  disclosure("Check the payroll totals",pay)+'</div>');
}
const works=finance.construction;
const awardLink=a=>source(a.url,date(a.day)+" · "+a.item+" · "+a.tally,a.first,a.last);
const commitments=()=>annual(works.page,"Construction schedule");
const projectTotals=c=>compare([["Bid award",usd(c.bid)],["Work completed",c.completed?usd(c.completed):"—"],["Remaining commitment",usd(c.remaining)]]);
function constructionCard(c){
 const a=c.award,flag=!a?"Award open":c.contract!==a.contract?"Number conflict":c.basis==="above_limit"?"$1 difference":
  c.contract==="25300367"?"Conditional award":c.contract==="25300022"?"Later increase":"Base amount";
 const label=c.vendor+" · Schedule "+c.contract;
 const amount=a?"<b>"+cash2(a.limitCents)+" original limit</b> · "+esc(a.board)+" · Contract "+esc(a.contract):"";
 const refs=a?[awardLink(a)]:[];
 if(a?.rowId)refs.push(source(byId.get(a.rowId).url,"Agenda terms"));
 if(c.contract==="25300022")refs.push(source(packetOn(works.laterChange.day),"Later increase",396,397),actionLink(byId.get(works.laterChange.rowId)));
 if(c.contract==="25300367")refs.push(source(works.pool.url,"Shared funding",6,7));
 if(c.contract==="26300330")refs.push(source(works.amendment.url,"Amendment",5),source(packetOn("2026-05-21"),"Drainage agreement",188));
 return card(c.title,label,tag(flag,!a||c.contract!==a.contract||c.basis==="above_limit"?"warn":""),
  '<p>'+amount+'</p>'+projectTotals(c)+'<p class="note">June 30, 2026 · Contract payments unknown. '+esc(c.note||"The bid amount excludes the approved contingency.")+'</p>'+sources(commitments(),...refs)+projectLines(c));
}
function purchaseCard(p){
 const actual=p.actualCents!==null;
 const compareFY=compare([["FY2026 original limit",cash2(p.limitCents)],["Reported spending",actual?cash2(p.actualCents):"Unknown"],
   actual?["Limit less reported",cash2(p.limitCents-p.actualCents)]:["Including commitments","Up to "+cash2(p.combinedUpperCents)]]);
 const staff=p.staff===179?disclosure("Compare 30 staffing accounts",finance.staffing.rows.filter(r=>r.revisedCents||r.actualCents)
   .concat(finance.staffing.rows.filter(r=>!r.revisedCents&&!r.actualCents)).map(r=>'<div class="doc"><b>'+esc(r.label)+' · '+esc(r.account)+'</b>'+
   compare([["Revised budget",cash2(r.revisedCents)],["Through April 16",cash2(r.actualCents)],["FY2027 budget",cash2(r.nextCents)]])+'</div>').join("")):"";
 return card(p.title,"FY2026 · "+p.cutoff,tag(actual?"Partial year":"Two limits · check","warn"),compareFY+
  '<p>'+esc(p.note)+'</p>'+sources(awardLink(p.vote),source(packetOn(p.day),"Staff history",p.staff),source(packetOn(p.day),"Schedule",p.detail))+staff+
  '<div class="doc"><b>FY2027 · separate approval</b> '+cash2(p.nextLimitCents)+sources(actionLink(byId.get(p.rowId)))+'</div>');
}
function differences(){
 const items=[];
 const add=(kind,title,label,note,refs,amounts="")=>items.push({kind,html:card(title,kind==="budget"?"Budget and spending":kind==="records"?"Meeting records":"Register checks",
  tag(label,label==="Supported by bid"?"good":"warn"),amounts+'<p>'+esc(note)+'</p>'+refs)});
 paymentExceptions(add);
 const radio=finance.purchases.find(p=>p.staff===404),temp=finance.purchases.find(p=>p.staff===179);
 add("budget","Harris radios · two FY2026 limits","Original vote found",radio.note,
  sources(awardLink(radio.vote),source(packetOn(radio.day),"Staff history",404),source(packetOn(radio.day),"Analysis",405)),
  compare([["Original approval",cash2(radio.limitCents)],["Staff analysis","$1,200,000"],["Spending and commitments","Up to $800,000"]]));
 add("budget","Temporary staffing · FY2025 figures","Cause open",
  "The narrative calls $588,410 final. All 30 accounts add to $630,884.77 in the attachment. Paid lines for those accounts in the public checkbook total $629,420.37. The scope of the three figures needs confirmation.",
  sources(source(packetOn(temp.day),"Narrative",179),source(packetOn(temp.day),"Department schedule",182),bookLink()),
  compare([["Staff narrative","$588,410"],["Account detail",cash2(finance.staffing.priorCents)],["Difference",cash2(finance.staffing.priorCents-58841000)]]));
 const granite=works.contracts.find(c=>c.contract==="26300330"),road=works.contracts.find(c=>c.contract==="26300228");
 add("budget","East William Street · which contract?","Number conflict",
  "The schedule uses 26300330 for Granite. The original award and amendment say 25300330. The vendor, street and rounded award align. The Lumos drainage agreement uses 26300330 for $168,000. Sunset Park also prints that number on its bid sheet and 26300300 in its staff report. These are separate projects.",
  sources(commitments(),awardLink(granite.award),source(works.amendment.url,"Street amendment",5),source(packetOn("2026-05-21"),"Lumos agreement",186,188),source(packetOn("2026-05-07"),"Sunset Park staff",104),source(packetOn("2026-05-07"),"Park bid sheet",107)),
  compare([["Granite limit",cash2(granite.award.limitCents)],["Schedule award",usd(granite.bid)],["Work to June 30",usd(granite.completed)]]));
 add("budget","Construction schedule · two totals differ","$1 each",
  "The sum of the rows is $1 above the printed total in both the award and completed work columns. The Airport Road award is also $1 higher than the commission limit. That could explain the award difference alone. The remaining commitments agree. No payment difference has been established.",
  sources(commitments(),awardLink(road.award))+"<b>Airport Road and East College Parkway</b>"+compare([["Commission limit",cash2(road.award.limitCents)],["Schedule award",usd(road.bid)],["Work to June 30",usd(road.completed)]]),
  "<b>Printed totals</b>"+projectTotals(works.printed)+"<b>Sum of twelve projects</b>"+projectTotals(works.sums));
 add("budget","Quill · contingency balance","$1,260 difference",
  "In October staff reported $171,260 remaining and asked for $580,000 more to reach $750,000. The stated amounts add to $751,260. The approved limit rose by $580,000. The cause of the balance difference remains open.",
  sources(source(packetOn(works.laterChange.day),"Staff report",397),actionLink(byId.get(works.laterChange.rowId)),commitments()));
 const r911=fy.funds.find(f=>f.page===393), grant=fy.funds.find(f=>f.page===367);
 add("budget","911 Surcharge Fund","City explanation","The city attributes the gap to a missed budget adjustment for a ten-year software subscription. The statement records $4,742,209 both as capital outlay and as a financing source. The annual payment and the initial liability are different measures.",
  sources(annual(393,"Budget and actual"),annual(303,"Budget note"),annual(316,"Subscription",317)),glance(r911));
 add("budget","Grant Fund · two budget figures","Cause open","The year-end schedule also lowers miscellaneous revenue from $876,829 to $811,829. The parallel change helps locate the difference but does not establish why it changed.",
  sources(june(1582,"June schedule"),annual(347,"Year-end schedule"),actionLink(rowOn("06-18","22.c"))),
  compare([["June amendment",usd(grant.amendment.budget)],["Final budget",usd(grant.budget)],["Change",usd(grant.amendment.difference)]]));
 const oct=listingOn("10-15"), gis=rowOn("10-15","11.a"), esri=finance.candidates.find(v=>v.disputed).checks.find(c=>c.amountCents===6660000);
 add("records","October 15 · GIS software and traffic barriers","Vote unresolved","The draft and posted motion omit 11.a and 11.b. Captions include both. A later ESRI check matches one annual fee and was uncleared in that register. There is no contract reference. Both outcomes remain open.",
  sources(source(gis.minutes.url,"Written motion",3),source(gis.minutes.url,"Items",4,5),source(packetOn("2026-11-19"),"Earlier draft",9),
   source(packetOn(esri.reportDay),"ESRI check",esri.page),annual(11,"Later draft"))+clip(oct.broadcast),
  compare([["GIS proposal","$199,800"],["Barriers proposal","$294,357.80"],["ESRI check",cash2(esri.amountCents)]]));
 add("budget","Quill · available Water Fund balances","Timing open","The $908,579 balance less the $321,180 change equals $587,399. Subtracting $580,000 from $1,532,462 gives $952,462, leaving $43,883 unexplained if those balances were sequential. Staff gives no common timestamp. This is not evidence of a missing payment.",
  sources(...[309,397,476].map((p,i)=>source(packetOn("2026-10-01"),"15."+"abc"[i],p))),
  compare([["15.a · engineering","$587,399"],["15.b · contingency","$1,532,462"],["15.c · inspection","$908,579"]]));
 add("budget","Community Center roof · base bid","Supported by bid","The comparison is $2 higher. The bid schedule, agenda and contract arithmetic support $1,593,423. The contract limit includes the alternate and contingency.",
  sources(source(packetOn("2026-11-05"),"Comparison",59),source(packetOn("2026-11-05"),"Bid schedule",61),actionLink(rowOn("11-05","9.a"))),
  compare([["Comparison","$1,593,425"],["Bid schedule","$1,593,423"],["Limit","$1,981,807.30"]]));
 add("budget","Which fiscal year did the board adopt?","Year discrepancy","The June 4 IT report describes the May 21 adoption as FY2026. The May motion specifies FY2027. The new IT authority is for FY2027, so the $651,764 in FY2026 expenses cannot be deducted from its $2 million limit.",
  sources(source(packetOn("2026-06-04"),"Prior action",75),source(packetOn("2026-06-04"),"IT spending",78),actionLink(rowOn("05-21","17.a"))));
 add("budget","Redevelopment · avoid counting twice","Year discrepancy","The May 21 recommendation mentions both fiscal years. Its fiscal section and the supervisors’ resolution refer to FY2027. Count the $6,938,803 authorization once. FY2026 fund expenditures predate that budget.",
  sources(source(packetOn("2026-05-21"),"Fiscal note",578),source(packetOn("2026-05-21"),"Resolution",581),actionLink(rowOn("05-21","30.a"))));
 add("budget","February 5 · budget amendment","As amended","The proposal shows $190,247,502. The discussion refers to $187 million and the motion adopted Resolution 2026-R-4 as amended. The exact change needs the executed resolution. Neither amount is expenditure.",
  sources(actionLink(rowOn("02-05","13.a")),source(rowOn("02-05","13.a").url,"Agenda")));
 const b=finance.building, nov=packetOn("2026-11-19");
 const amount=checks=>cash2(checks.reduce((v,c)=>v+c.amountCents,0));
 const bills=b.checks.map(c=>source(packetOn(c.reportDay),date(c.issued)+" · "+cash2(c.amountCents)+(c.cleared?" cleared":" outstanding"),c.page));
 add("budget","Building permits · professional services","Commitments above budget",
  "Account 5251414-500309 was $25,000 short before the two proposed increases. Staff points to about "+cash2(b.salaryOffsetCents)+" of salary savings and "+cash2(b.workingCapitalCents)+" of working capital. Both reports mark the costs budgeted. The November draft lists both items under consent. Check the final minutes and funding transfers.",
  sources(source(nov,"Bureau Veritas",174),source(nov,"4Leaf",200),annual(12,"Draft consent",14))+
  '<div class="doc"><b>Bureau Veritas · FY2027 supplier checks</b><p class="note">These entries include checks before and after November 19. The register has no contract number. The payee on the 4Leaf checks has a different legal name, so those checks remain separate.</p>'+
  compare([["Original contract","$75,000"],["Supplier cleared",amount(b.checks.filter(c=>c.cleared))],["Supplier uncleared",amount(b.checks.filter(c=>!c.cleared))]])+sources(...bills)+'</div>',
  compare([["Original budget",cash2(b.budgetCents)],["Already committed",cash2(b.commitments)],["If both increases pass",cash2(b.proposedCents)]]));
 add("budget","Flagpole agreement · November 19, item 9.b","Future costs open",
  "The agenda describes no cost to the city. The proposed agreement caps state reimbursement for actual project costs at $20,000 and leaves maintenance, repairs and permits with the city. Staff expects minimal maintenance. The draft minutes omit the no-cost phrase. Neither a reimbursement nor a lifetime cost is established.",
  sources(source(nov,"Staff report",121,122),source(nov,"Terms",123,124),annual(13,"Draft item")));
 for(const l of data.listings.filter(l=>l.proceedings.records.some(d=>d.conflict)))items.push({kind:"records",html:minutes(l)});
 for(const r of finance.reports.filter(r=>r.voidCount||r.earlyClearCount||r.postdatedCount||r.outside.length||r.payrollCents!==r.payrollStatedCents||r.totalCents!==r.statedCents))items.push({kind:"registers",html:periodCard(r)});
 return items;
}
function financialView(view,k,q){
 const stats=finance.summary;
 let focus="",cards=[];
 const head=(label,title,note,links)=>'<section class="callout"><span class="eyebrow">'+esc(label)+'</span><h2>'+esc(title)+'</h2><p>'+esc(note)+'</p>'+links+'</section>';
 if(view==="differences")cards=differences().filter(x=>k==="all"||k===x.kind).map(x=>x.html);
 else if(["contracts","invoices","matches"].includes(k)){
  ({focus,cards}=paymentView(k,head));
 }else if(k==="purchases"){
  focus=head("Purchasing · FY2026","What had the city spent when it asked to renew?",
   "Each comparison uses the original board authorization and the spending reported so far for that fiscal year. The gap can include future purchases and outstanding commitments. The next fiscal year’s approval appears separately.",'');
  cards=finance.purchases.map(purchaseCard);
 }else if(k==="construction"){
  focus=head("June 30, 2026 · Construction commitments",usd(works.printed.completed)+" in reported work",
   "These are the city’s printed totals for work through June 30. The twelve rows add to $1 more for both awards and completed work. Some awards include contingency. A dash means no work value was reported. Contract payments require separate evidence.",
   projectTotals(works.printed)+sources(commitments())+'<p class="note">10 matching contract numbers · 1 probable match · 1 award open</p>');
  cards=works.contracts.map(constructionCard);
 }else if(k==="registers"){
  focus=head("Dec 8, 2025 – Dec 4, 2026 · 12 reporting periods",stats.count.toLocaleString("en-US")+" entries checked",
   "Each report is a snapshot. A later clearance may be absent. The printed totals include "+stats.voidCount+" void entries worth "+cash2(stats.voidCents)+". These dates span two fiscal years. Keep this series separate from annual expenses.",
   compare([["AP and wires as printed",cash2(stats.totalCents)],["Cleared at each cutoff",cash2(stats.clearedCents)],["Outstanding at each cutoff",cash2(stats.outstandingCents)]]));
  cards=finance.reports.map(periodCard);
 }else if(k==="vendors"){
  focus=head("Selected suppliers · through Dec 4, 2026","What the checks can establish","A supplier match is a lead. Each card shows checks dated after that meeting, including payments that may relate to earlier work. A purchase order or invoice is needed to calculate contract spending. A zero means no matching entry in this snapshot.","");
  cards=finance.candidates.map(vendorCard);
 }else{
  const combined=[...fy.funds,...fy.services];
  const list=k==="services"?fy.services:k==="amended"?combined.filter(f=>f.amendment):fy.funds;
  if(k==="funds")focus=head("FY2026 · Year ended June 30 · 27 governmental funds",usd(fy.actual)+" in reported expenditures",
    "The reported expenditures add up to the city’s statement. The budget comes from the individual fund schedules. Some projects span several years, so the difference can include work still to come.",
    glance(fy)+paymentNav()+'<div class="sources"><a href="#spending/purchases">Approved vs. spent</a><a href="#spending/construction">Construction contracts</a><a href="#spending/vendors">Supplier payments</a></div>'+sources(annual(284,"Governmental funds"),annual(348,"Budget explanations"),annual(201,"Report on Dec 17 agenda")));
  if(k==="services")focus=head("Six enterprise and four internal service funds","Operating expenses and capital cash flows","These figures use different accounting measures. Operating expenses can include depreciation. Capital purchases show cash outflows as positive amounts. Compare each against its own budget.","");
  if(k==="amended")focus=head("June 18 · Resolution 2026-R-18","Compare the June schedules with year-end budgets","The amendment was adopted 5–0–0. Ten of the eleven matched schedules agree. The Grant Fund differs by $65,000. Use the final report for year-end comparisons.",sources(june(1569,"Staff report"),actionLink(rowOn("06-18","22.c"))));
  const priority=f=>f.page===393?0:f.page===363?1:f.page===367?2:3;
  cards=[...list].sort((a,b)=>priority(a)-priority(b)).map(fundCard);
 }
 const template=document.createElement("template");
 template.innerHTML=cards.join("");
 const entries=[...template.content.children].filter(node=>{
  const text=searchable(node.textContent);
  return !q||q.split(" ").every(part=>text.includes(part));
 });
 el("focus").innerHTML=q?"":focus;
 el("count").textContent=entries.length+" "+(view==="differences"?"records":k==="contracts"?"contracts":k==="invoices"?"purchase records":k==="registers"||k==="matches"?"reporting periods":k==="vendors"?"supplier comparisons":k==="construction"?"contracts":k==="purchases"?"purchase comparisons":"funds");
 el("records").replaceChildren(...entries);
 if(!entries.length)el("records").innerHTML='<p class="muted">No matches. Try another filter or reset this view.</p>';
 el("more").hidden=true;
}
