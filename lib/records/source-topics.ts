// Use a known topic for both the private inbox key and the public return path.
// Never turn a visitor-supplied URL into a navigation target.
export const sourceTopics = {
  "carson-payments": {
    name: "Carson City payments", href: "/records?section=payments#invoice-evidence",
    example: "Check 911119444 or a purchase order number",
    help: "A check register can show clearance. An invoice, voucher or purchase order can show which project a payment covered.",
  },
  "washoe-invoices": {
    name: "Washoe County invoices", href: "/records?section=invoices",
    example: "Invoice or check number", help: "Look for an invoice, remittance or purchase order that identifies the payment and the work.",
  },
  "washoe-grants": {
    name: "Washoe County grants", href: "/records?section=grants",
    example: "Grant name and award date", help: "Look for a voucher or payment record that identifies the award.",
  },
  "washoe-contracts": {
    name: "Washoe funding and contracts", href: "/records?section=trails",
    example: "Contract number or agenda item", help: "A signed contract, amendment or vote record can establish what the county authorized.",
  },
  "washoe-campaigns": {
    name: "Washoe campaign reports", href: "/records?section=campaigns",
    example: "Candidate, year and quarter", help: "Include the official report or amendment, its filing date and the line or schedule.",
  },
  "nevada-campaigns": {
    name: "Nevada campaign filings", href: "/records/state-filings",
    example: "Candidate, office and filing period", help: "An original or amended filing with a filer ID can distinguish candidates and reporting periods.",
  },
  "nevada-businesses": {
    name: "Nevada business contributions", href: "/records?section=businesses",
    example: "Business name and contribution date", help: "Include a dated public business filing. An agent or manager may have a different role from an owner.",
  },
  "nevada-minutes": {
    name: "Nevada meeting minutes", href: "/records?section=minutes",
    example: "Jurisdiction, meeting date and item", help: "Look for adopted minutes, corrections or a recording with a timestamp.",
  },
  "washoe-votes": {
    name: "Washoe commission votes", href: "/records?section=motions",
    example: "Meeting date and motion number", help: "Include the roll call, minutes or a timestamp for the recorded vote.",
  },
} as const;

export type SourceTopic = keyof typeof sourceTopics;
export const topicIds = Object.keys(sourceTopics) as SourceTopic[];
export function isTopic(value: unknown): value is SourceTopic {
  return typeof value === "string" && Object.hasOwn(sourceTopics, value);
}
export const sectionTopics = {
  trails: "washoe-contracts", invoices: "washoe-invoices", campaigns: "washoe-campaigns",
  businesses: "nevada-businesses", grants: "washoe-grants", minutes: "nevada-minutes",
  motions: "washoe-votes", payments: "carson-payments",
} as const satisfies Record<string, SourceTopic>;

export function supplyHref(topic: SourceTopic, reference = "") {
  return "/records/supply?topic=" + topic + (reference ? "&ref=" + encodeURIComponent(reference.slice(0,140)) : "");
}
