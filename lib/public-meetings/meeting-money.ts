// Describe the role in the same clause as the amount. There is deliberately
// no default roll-up across amounts, items, funding sources or meetings.
export type MoneyReference = { amount: string; role: string; cents: string | null };
const cash = /-?\$\s*-?\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|[kmb])\b)?/gi;

function centsFor(value: string) {
  const parts = value.replace(/\s/g, "").match(/^(-?)\$(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(thousand|million|billion|[kmb])?$/i);
  if (!parts || (parts[1] && parts[2]) || parts[3].length > 24) return null;
  const exp = ({ thousand: 3, million: 6, billion: 9, k: 3, m: 6, b: 9 } as Record<string, number>)[parts[5]?.toLowerCase()] ?? 0;
  const fraction = parts[4] ?? "";
  if (fraction.length > exp + 2) return null;
  const digits = parts[3].replaceAll(",", "") + fraction.padEnd(exp + 2, "0");
  return BigInt((parts[1] || parts[2]) + digits).toString();
}

function role(left: string, right: string) {
  const cap = /(?:not[- ]to[- ]exceed(?: (?:contract|aggregate|total|annual|amount|cost|of)){0,5}|up to|maximum (?:of|amount of|aggregate principal amount of))\s*$/i.test(left);
  const rate = right.match(/^\s*(?:per\s+(fiscal year|year|month|day|hour|unit|student|mile|acre)\b|(annually|monthly|hourly)\b)/i);
  const annual = /\b(?:annual(?:ly)?|per (?:fiscal )?year)\b[^$;]{0,30}$/i.test(left) || rate && /year|annual/i.test(rate[0]);
  if (/\b(?:deobligation|deobligate|return of funds)\b.{0,36}$/i.test(left) || /^\s+deobligation\b/i.test(right)) return "Proposed deobligation";
  if (/\b(?:increase|additional amount|increase to contingency funding) of\s*$/i.test(left) ||
      /^(?:\s+increase|\s+to contingency funding)\b/i.test(right)) return "Proposed increase";
  if (/\b(?:decrease|reduction) of\s*$/i.test(left)) return "Proposed reduction";
  if (/\bcontingency(?: amount| funding)?(?: of)?\s*$/i.test(left) || /^\s+(?:for |in )?(?:the )?contingency\b/i.test(right)) return "Contingency";
  if (/\b(?:estimated|appraised|market) value (?:of|at)\s*$/i.test(left)) return "Estimated value";
  if (/\b(?:local match|matching funds|city match)\b[^.;]{0,36}$/i.test(left)) return "Local match";
  if (cap && /\b(?:revised|new)\s+(?:total\s+)?(?:award amount\s+)?not[- ]to[- ]exceed\b/i.test(left)) return "Revised ceiling";
  if (cap && /principal amount of\s*$/i.test(left)) return "Principal limit";
  if (annual) return cap ? "Annual ceiling" : "Annual amount";
  if (rate || /\b(?:hourly rate|monthly installments?)(?: of| not[- ]to[- ]exceed)?\s*$/i.test(left)) return cap ? "Rate limit" : "Rate or installment";
  if (cap) return "Ceiling";
  if (/\bfrom\s*$/i.test(left) && /^\s+to\s+\$/i.test(right)) return "Starting amount";
  if (/\bfrom\s+\$\s*[\d,.]+(?:\s*(?:million|billion|thousand))?\s+to\s*$/i.test(left)) return "Revised amount";
  if (/^\s+for the bid alternate\b/i.test(right)) return "Bid alternate";
  if (/\b(?:base bid|base price)\b[^.;]{0,38}$/i.test(left) || /^\s+for the base bid\b/i.test(right)) return "Bid amount";
  if (/\bgrant(?: funding| award)?(?: in the amount)? of\s*$/i.test(left)) return "Grant amount";
  if (/\b(?:estimated|approximately|projected)\b[^.;]{0,26}$/i.test(left)) return "Estimate";
  return "Amount cited";
}

export function meetingMoney(text: string): MoneyReference[] {
  const list: MoneyReference[] = [];
  let previousEnd = 0;
  for (const match of text.matchAll(cash)) {
    const amount = match[0].replace(/,+$/, "");
    const end = match.index + amount.length;
    // Preserve evidence of malformed figures but never calculate with them.
    const cents = /^(?:\w|\.\d|,\d)/.test(text.slice(end, end + 2)) ? null : centsFor(amount);
    const before = text.slice(Math.max(0, match.index - 100), match.index);
    const left = text.slice(Math.max(previousEnd, match.index - 100), match.index).split(/[;.!?]\s/).at(-1)!;
    const right = text.slice(end, end + 64);
    const label = role(/\bfrom\s+\$\s*[\d,.]+\s+to\s*$/i.test(before) ? before : left, right);
    list.push({ amount, role: cents == null ? "Check source" : label, cents });
    previousEnd = end;
  }
  return list;
}

export function costContext(text: string) {
  const figures = meetingMoney(text);
  if (!figures.length) return null;
  const roles = new Set(figures.map(f => f.role));
  if (roles.has("Check source")) return "Check the original for a figure with unclear formatting.";
  if (/\b(?:bonds?|debt|refunding)\b/i.test(text) && /\b(?:issue|issuance|financing|principal|guarantee)\b/i.test(text))
    return "Check how much would be new borrowing, how much would refinance debt and which approvals remain.";
  if (roles.has("Proposed deobligation"))
    return "This would release previously committed funding. Check the remaining award and any effect on services.";
  if (figures.length === 2 && figures[0].role === "Proposed increase" && figures[1].role === "Revised ceiling" &&
      /(?:resulting in a new|for a revised) (?:total )?not[- ]to[- ]exceed/i.test(text))
    return "The revised ceiling includes the proposed increase. Actual payments require a separate spending record.";
  if (roles.has("Contingency") && (roles.has("Ceiling") || roles.has("Revised ceiling")))
    return "Check which contingency is included in the contract limit and when it can be used.";
  if (roles.has("Estimated value") && /\bdonat/i.test(text))
    return "This figure values a donation. Check for any ongoing maintenance or operating costs.";
  if (roles.has("Ceiling") && (roles.has("Annual amount") || roles.has("Rate or installment") || roles.has("Rate limit") || roles.has("Annual ceiling")))
    return "A term limit may include the annual or periodic amounts. Check the dates before comparing costs.";
  if (/\bgrant\b/i.test(text)) return "Check the local contribution and any continuing costs after the grant ends.";
  if (roles.has("Ceiling") || roles.has("Annual ceiling")) return "A spending limit alone cannot establish how much was paid.";
  return null;
}
