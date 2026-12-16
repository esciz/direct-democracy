// Only selected corporate distributions reach this file. Other payees are
// represented by the monthly counts and amounts.
const pay=finance.payments;
const bookLink=()=>source(pay.source.page,"City checkbook");
const exportsLink='<a download href="payment-lines.csv">Payment detail CSV</a>';
const paymentNav=()=>'<div class="sources"><a href="#spending/contracts">By contract</a><a href="#spending/invoices">Invoices and orders</a><a href="#spending/matches">Checkbook comparison</a>'+exportsLink+bookLink()+'</div>';
const paymentCount=p=>p.payments.length+(p.payments.length===1?" check":" checks")+" · "+p.invoiceCount+(p.invoiceCount===1?" invoice ID":" invoice IDs");
function paymentLines(p){
 return disclosure("Trace "+paymentCount(p),p.payments.map(c=>{
  const reg=c.register;
  const note=!reg?"Outside reviewed registers":reg.state!=="matched"?"Check total differs · verify":date(reg.issued)+(reg.cleared?" · Cleared "+date(reg.cleared):" · Open at register cutoff");
  const rows=c.lines.map(l=>'<div class="line"><b>'+cash2(l.cents)+'</b> · '+esc(l.description)+
   '<p class="note">Ledger '+date(l.day)+' · Invoice ID '+esc(l.invoice)+' · Account '+esc(l.account)+'</p></div>').join("");
  return '<div class="doc"><b>Check '+esc(c.id)+' · '+cash2(c.allocatedCents)+'</b>'+
   '<p class="note">'+esc(note)+(c.mixed?". Other lines bring this check to "+cash2(c.allCents)+".":"")+'</p>'+rows+
   (reg?sources(source(packetOn(reg.reportDay),"Register",reg.page)):"")+'</div>';
 }).join("")+sources(bookLink(),exportsLink));
}
function contractCard(c){
 const a=c.award;
 return card(c.title,"Contract "+a.contract,tag("Number and vendor match","good"),
  '<p>'+esc(c.name)+' · '+esc(a.board)+'</p>'+
  compare([["Amended limit",cash2(a.limitCents)],["Paid lines",cash2(c.paidCents)],["Limit less lines",cash2(c.gapCents)]])+
  '<p class="note">Ledger dates '+date(c.first)+' – '+date(c.last)+'. Includes activity before the amendment. '+cash2(c.registerCents)+' also ties to reviewed check totals. '+cash2(c.clearedCents)+' was marked cleared at those cutoffs.</p>'+
  sources(awardLink(a),bookLink())+paymentLines(c));
}
function invoiceCards(){
 const t=pay.tyler,p=pay.solenis,f=pay.priorSolenis,ty=byId.get(t.rowId),so=byId.get(p.rowId);
 const check=t.payments[0];
 return [
  card(t.title,"April 16 · 11.b",tag("Invoice and cleared check","good"),
   compare([["Approved limit",cash2(t.limitCents)],["Invoice",cash2(t.invoice.totalCents)],["Cleared",cash2(t.clearedCents)]])+
   '<p>Staff named invoice '+esc(t.invoice.id)+'. All '+t.invoice.lines+' lines add to the check amount, '+cash2(t.gapCents)+' below the limit. Check '+check.id+' cleared '+date(check.register.cleared)+'.</p>'+
   '<p class="note">The vendor invoice and city ledger use different identifiers. The vendor, Munis renewal description, account and exact total agree. The customer PO box is blank. The invoice was due March 17, before the April vote.</p>'+
   compare([["Ledger invoice ID",check.lines[0].invoice],["Software maintenance",cash2(t.softwareCents)],["Prepaid",cash2(t.prepaidCents)]])+
   sources(actionLink(ty),source(ty.minutes.url,"Item",ty.minutes.first),source(packetOn(ty.day),"Staff",149),
    source(packetOn(ty.day),"Invoice",150,152),source(packetOn(ty.day),"Total",152),source(packetOn(check.register.reportDay),"Check",check.register.page))+paymentLines(t)),
  card(p.title,"August 6 · 12.a",tag("Order figures differ","warn"),
   compare([["Order in minutes",cash2(p.motionCents)],["Staff explanation",cash2(p.staffCents)],["Two cleared checks",cash2(p.clearedCents)]])+
   '<p>Both checks cleared before the August ratification. The entries identify a partial Praestol delivery and the rest of the six units. The checks support the higher figure. The actual PO number is missing.</p>'+
   '<p class="note">The order counts toward the FY2027 limit. The separate September payment is included below. Later supplier checks lack checkbook detail in this snapshot.</p>'+
   compare([["Annual limit",cash2(p.annualCents)],["September check",cash2(p.later.paidCents)],["FY2027 lines found",cash2(p.paidCents+p.later.paidCents)]])+
   sources(actionLink(so),source(so.minutes.url,"Item",4),source(packetOn(so.day),"Staff",217,218),source(packetOn(so.day),"Product",219))+
   disclosure("Check the quoted price",
    '<p>Solenis quoted '+cash2(p.scenario.perPoundCents)+' per pound delivered. If the six units were full '+p.scenario.totePounds.toLocaleString("en-US")+' lb totes at that rate, the subtotal would be '+cash2(p.scenario.sixTotesCents)+', '+cash2(p.paidCents-p.scenario.sixTotesCents)+' below the payments.</p>'+
    '<p class="note">The underlying contract lists a $1.92 maximum per pound before applicable taxes. The invoice and receiving slips are needed to check weight, price and adjustments. This illustration cannot establish an overcharge.</p>'+
    sources(source(packetOn(so.day),"City quote",219),source(packetOn(so.day),"Contract schedule",222)))+
   paymentLines(p)+disclosure("Later FY2027 purchase",paymentLines(p.later))),
  card(f.title,"April 2 · 9.a",tag("Separate fiscal year"),
   compare([["Revised limit",cash2(f.limitCents)],["Numbered payments",cash2(f.paidCents)],["No check number",cash2(f.unlinkedCents)]])+
   '<p>The city raised the FY2026 limit by $30,000. The extra ledger line uses check number zero. Its payment mechanism and contract are unresolved, so it stays outside the numbered total.</p>'+
   sources(actionLink(byId.get(f.rowId)),source(packetOn(so.day),"Prior authority",217),bookLink())+paymentLines(f)),
 ];
}
function projectLines(c){
 const p=pay.projects.find(p=>p.schedule===c.contract);
 if(!p)return "";
 const gap=c.contract==="26300335"?warn("The August softball lines exceed the June schedule’s bid by "+cash2(p.paidCents-c.bid*100)+". The same check also paid for cemetery planting. The bid, final authorized scope and payments need separate confirmation."):"";
 const caveat=c.contract==="25300022"?" A separate retention release and interest share a Farr check. Their descriptions omit Quill and they stay outside this sum.":"";
 return '<div class="doc"><b>'+cash2(p.paidCents)+' in project payments</b> '+tag("Supplier and project","warn")+
  '<p class="note">'+date(p.first)+' – '+date(p.last)+'. These checkbook lines name the project and supplier. The contract number is absent. Totals include only the named lines and associated signed credits.'+caveat+'</p>'+
  compare([["Capital through FY2026",cash2(p.capitalCents)],["Retainage through FY2026",cash2(p.retentionCents)],["FY2027 net to date",cash2(p.subsequentCents)]])+
  gap+paymentLines(p)+'</div>';
}
function differentTotals(day){
 const rows=pay.differences.filter(d=>d.reportDay===day);
 if(!rows.length)return "";
 return disclosure("Review "+rows.length+(rows.length===1?" different total":" different totals"),rows.map(d=>
  '<div class="doc"><b>'+(d.type==="WIRE"?"Wire ":"Check ")+esc(d.id)+' · '+date(d.issued)+'</b>'+
  compare([["Register",cash2(d.registerCents)],["Checkbook",cash2(d.ledgerCents)],["Difference",cash2(d.deltaCents)]])+
  '<p class="note">'+(d.cleared?"Cleared "+date(d.cleared):"Open at cutoff")+
  (d.invoices.length?" · Ledger invoice IDs "+esc(d.invoices.join(", ")):"")+'</p>'+
  sources(source(packetOn(day),"Register",d.page))+'</div>').join(""));
}
function matchCard(p){
 const r=finance.reports.find(r=>r.day===p.day);
 return card(date(r.start)+" – "+date(r.end),p.total.toLocaleString("en-US")+" entries",tag(p.matched+" matched",p.matched?"good":"warn"),
  compare([["Matched payments",cash2(p.matchedCents)],["Cleared at cutoff",cash2(p.clearedCents)],["Ledger lines",p.matchedLines.toLocaleString("en-US")]])+
  '<p class="note">'+p.absent+' without a checkbook match · '+p.voids+' void · '+p.differences+' different totals'+
  (p.earlierYears?' · '+p.earlierYears+' with entries before FY2025':'')+'</p>'+
  (p.differences?compare([["Register · different",cash2(p.differentRegisterCents)],["Checkbook · different",cash2(p.differentLedgerCents)],["Register less ledger",cash2(p.differentRegisterCents-p.differentLedgerCents)]]) : "")+
  sources(source(packetOn(p.day),"Register",r.first,r.last),bookLink())+differentTotals(p.day));
}
function paymentView(k,head) {
 const s=pay.summary;
 if(k==="contracts") return {focus:head("Three contracts · "+date(pay.source.retrieved)+" review",cash2(pay.contractPaidCents)+" tied to contract numbers",
  "Each paid line identifies the supplier and contract. Mixed checks contribute only their matching lines. The limits include amendments. A difference can include work still due or payments outside this export.",
  compare([["City ledger",cash2(pay.contractPaidCents)],["Also in registers",cash2(pay.contractRegisterCents)],["Cleared at cutoffs",cash2(pay.contractClearedCents)]])+
  '<p class="note">These columns overlap. The latest numbered payment entry in the ledger is dated '+date(pay.paidThrough)+'.</p>'+paymentNav()),cards:pay.contracts.map(contractCard)};
 if(k==="invoices")return {focus:head("Supporting documents","From approval to payment",
  "Follow the motion, the invoice or purchase-order description and the cleared check. The city’s internal invoice ID may differ from the supplier’s invoice number.",paymentNav()),cards:invoiceCards()};
 return {focus:head("12 registers · "+s.total.toLocaleString("en-US")+" entries",s.matched.toLocaleString("en-US")+" exact payment matches",
  "The check number, vendor and sum of signed paid entries must agree. A match verifies a payment total. Assigning it to a contract takes additional evidence.",
  compare([["Matched amount",cash2(s.matchedCents)],["Different totals",s.differences],["No matching number",s.absent.toLocaleString("en-US")]])+
  '<p class="note">'+s.voids+' voids excluded. '+pay.after.toLocaleString("en-US")+' entries follow the latest matched check on '+date(pay.lastCheck)+'. '+s.earlierYears+' exact matches use lines from before FY2025. Dates are preserved separately.</p>'+
  '<p class="note">A difference may reflect which accounts the public ledger includes. The register and ledger totals are shown side by side for review.</p>'+
  sources('<a download href="register-comparison.csv">Monthly comparison CSV</a>','<a download href="different-totals.csv">Different totals CSV</a>',bookLink())),cards:pay.periods.map(matchCard)};
}
function paymentExceptions(add){
 const p=pay.solenis,so=byId.get(p.rowId),w=pay.wire,f=pay.staffing;
 add("budget","Solenis · July 1 purchase order","$3,000 conflict",
  "The staff title and minutes show $22,552.98. The explanation and two cleared checks point to $25,552.98. Both checks predate the August vote. Verify the original order before resolving the difference. The order is included in the $150,000 annual limit.",
  sources(actionLink(so),source(so.minutes.url,"Written item",4),source(packetOn(so.day),"Report",217,218),...p.payments.map(c=>source(packetOn(c.register.reportDay),"Check "+c.id,c.register.page)),'<a href="#spending/invoices">Review the order</a>'),
  compare([["Minutes",cash2(p.motionCents)],["Staff explanation",cash2(p.staffCents)],["Cleared",cash2(p.clearedCents)]]));
 add("registers","June 2 · Zions Bank wire "+w.check.id,"Different totals",
  "Only two ledger lines appear under this number. Both refer to school district principal and interest. The register shows a larger wire, uncleared at that cutoff. Its allocation and any amounts outside the ledger remain open. This gap alone cannot establish an error or a loss.",
  sources(source(packetOn(w.check.reportDay),"Wire",w.check.page),bookLink(),'<a href="#spending/matches">Compare registers</a>'),
  compare([["Wire register",cash2(w.check.amountCents)],["Ledger lines",cash2(w.ledgerCents)],["Difference",cash2(w.check.amountCents-w.ledgerCents)]]));
 add("budget","Temporary staffing · FY2026 year end","Different scopes",
  "The 30 accounts in the May schedule show $568,310.04 through April 16. The city checkbook later lists $878,371.55 as paid for the same accounts in FY2026. This includes other suppliers and $250 without a check number. The two staffing vendors have additional activity on other accounts. The contract total remains open.",
  sources(source(packetOn("2026-05-21"),"Staffing schedule",182),bookLink()),
  compare([["Revised budget",cash2(finance.staffing.revisedCents)],["Numbered · 30 accounts",cash2(f.numberedCents)],["Two named vendors",cash2(f.namedCents)]]));
}
