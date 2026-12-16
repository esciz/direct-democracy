import type { Draft } from "../lib/carson-interpretation";

// Editorial examples prepared from two archived PDFs. Never treat these
// examples as provider responses or approved records. Recheck every excerpt.
export const examples: Record<string, Draft> = {
  "17.a": { claims: [
    { kind: "proposal", text: "Bill No. 104 would change how households apply for help with Carson City utility bills.", citations: [
      { source: "agenda-4", quote: "Bill No. 104, an ordinance revising various provisions of the Utility Ratepayer Assistance Program" },
    ] },
    { kind: "resident_effect", text: "Staff said the change would explicitly include renters who pay utility bills and let people apply throughout the year.", citations: [
      { source: "staff-215", quote: "specifying that residential ratepayers who are tenants and not owners of property are also eligible for assistance" },
      { source: "staff-215", quote: "instead authorizing applications to be submitted at any time" },
    ] },
    { kind: "money", text: "Staff described a credit of up to $400 per eligible utility account in a rolling 12-month period. Household income was one eligibility test.", citations: [
      { source: "staff-215", quote: "a cap of $400 in assistance that may be applied as credit to eligible utility accounts within a rolling 12-month period" },
      { source: "staff-216", quote: "household income to not exceed 200 percent of the federal poverty rate as a criterion for URAP eligibility" },
    ] },
    { kind: "decision", text: "The board approved Bill No. 104 on second reading, 5-0-0.", citations: [
      { source: "minutes-10", quote: "MOTION: Supervisor Giomi moved to adopt on second reading Bill No. 104, Ordinance No. 2026-6" },
      { source: "minutes-10", quote: "RESULT: APPROVED (5-0-0)" },
    ] },
    { kind: "correction", text: "The staff report listed Ordinance No. 2026-7. The motion corrected that number to 2026-6.", citations: [
      { source: "staff-215", quote: "Bill No. 104, Ordinance No. 2026-7" },
      { source: "minutes-10", quote: "Ordinance No. 2026-6, noting that the bill was incorrectly identified as Ordinance No. 2026-7 and was corrected." },
    ] },
    { kind: "unresolved", text: "Why did staff mark the item as unbudgeted while also reporting an available program budget of $33,623.61?", citations: [
      { source: "staff-216", quote: "Is it currently budgeted? No" },
      { source: "staff-216", quote: "for a total available budget of $33,623.61" },
    ] },
  ] },
  "18.a": { claims: [
    { kind: "proposal", text: "The city manager sought direction to start negotiations for a possible new downtown City Hall.", citations: [
      { source: "staff-228", quote: "to enter negotiations with the Hop & Mae Adams Foundation, or its partners, for the design, construction and eventual purchase of a new City Hall in downtown Carson City" },
    ] },
    { kind: "resident_effect", text: "The plan would bring municipal services together. Staff described how scattered offices make it harder for residents to get help.", citations: [
      { source: "staff-230", quote: "it is necessary to consolidate City services located in the existing City Hall, BRIC, and CCCR into a new City Hall" },
      { source: "staff-230", quote: "This has resulted in inefficiencies, higher operational costs, and diminished accessibility for residents seeking municipal services." },
    ] },
    { kind: "money", text: "Staff modeled $36,000,000 in borrowing at 5% over 30 years. Estimated annual debt payments were $2,329,455. Those figures were preliminary.", citations: [
      { source: "staff-231", quote: "Currently, staff anticipate a debt issuance of $36,000,000. Debt service payments for a 30- year issuance at 5% interest are estimated at $2,329,455 annually." },
    ] },
    { kind: "decision", text: "The board approved due diligence and negotiations, 4-1-0. The motion called for a proposed financing agreement to come back to the board.", citations: [
      { source: "minutes-15", quote: "MOTION: Supervisor Giomi moved to direct the City Manager to proceed with all required preparatory tasks and due diligence, including entering negotiations" },
      { source: "minutes-15", quote: "to return to the Board with a proposed agreement detailing financing" },
      { source: "minutes-16", quote: "RESULT: APPROVED (4-1-0)" },
    ] },
    { kind: "unresolved", text: "What financing terms did the city bring back, and did the board later authorize a purchase?", citations: [
      { source: "minutes-15", quote: "to return to the Board with a proposed agreement detailing financing" },
    ] },
  ] },
};
