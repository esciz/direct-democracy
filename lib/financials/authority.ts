// The Nevada aggregate adapter covers state and local filings. A matching
// name cannot establish the financing of a federal race, even for incumbents.
export function isFederalOffice(office: string) {
  return /\b(u\.?s\.?|united states|representative in congress)\b/i.test(office) || /^president$/i.test(office);
}

export function isUniversityPresident(office: string) {
  return /^President of (?:the )?University of /i.test(office);
}

export function supportsNevadaAggregate(office: string) {
  return !isFederalOffice(office) && !isUniversityPresident(office);
}
