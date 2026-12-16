export type OfficeIdentity = {
  id: string;
  name: string;
  officeTitle: string;
  jurisdictionName: string;
};

function normalize(value: string) {
  return value.toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
}

// Keep district, chamber, locality and all name parts. Never join on a surname
// or a title alone. Only known equivalent formats get a common seat key.
function seat(title: string, location: string) {
  const jurisdiction = normalize(location).replace(/ (nevada|nv)$/, "");
  const office = normalize(title);
  if (!office || !jurisdiction) return "";
  if (jurisdiction === "nevada legislature" || jurisdiction === "nevada") {
    const legislature = /^(?:nevada )?(assembly(?:member)?|senat(?:e|or)) district (\d+)(?: (?:assistant )?(?:majority|minority) (?:whip|leader))?$/.exec(office);
    if (legislature) return "nevada " + (legislature[1].startsWith("senat") ? "senate" : "assembly") + " district " + legislature[2];
  }
  const local = office.startsWith(jurisdiction + " ") ? office.slice(jurisdiction.length + 1) : office;
  if (jurisdiction.endsWith(" county")) {
    const district = /^(?:district ([a-z]|\d+) (?:county )?commissioner|(?:county )?commissioner district ([a-z]|\d+))$/.exec(local);
    if (district) return jurisdiction + " commissioner district " + (district[1] ?? district[2]);
  }
  return jurisdiction + " " + local;
}

function officeholderName(name: string, office: string) {
  if (office === "carson city supervisor ward 2" && name === 'Maurice "Mo" White') return "maurice white";
  return normalize(name);
}

export function sameOfficeholder(official: OfficeIdentity, name: string, office: string, jurisdiction: string) {
  const key = seat(official.officeTitle, official.jurisdictionName);
  return Boolean(key && name && key === seat(office, jurisdiction) &&
    officeholderName(name, key) === officeholderName(official.name, key));
}

// Some directory entries and financial imports use different primary keys.
// Ambiguity, conflicting IDs or a weak provider match must leave the gap visible.
export function resolveFinanceOfficialId(records: unknown[], official: OfficeIdentity) {
  const matches = records.filter((value): value is Record<string, unknown> => {
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.entityType === "official" && typeof row.name === "string" &&
      typeof row.office === "string" && typeof row.jurisdiction === "string" &&
      sameOfficeholder(official, row.name, row.office, row.jurisdiction);
  });
  if (matches.length !== 1) return null;
  const [match] = matches;
  if (match.entityId !== official.id && records.some(row => row && typeof row === "object" && "entityId" in row && row.entityId === official.id)) return null;
  const finance = match.campaignFinance as Record<string, unknown> | undefined;
  if (typeof match.entityId !== "string" || !finance) return null;
  if (match.entityId !== official.id && !official.id.startsWith("current-official-")) return null;
  if ((finance.snapshot || (Array.isArray(finance.cycleHistory) && finance.cycleHistory.length)) && finance.matchConfidence !== 1) return null;
  return match.entityId;
}
