// Keep drafts, account tools, and personal histories outside the measured area.
export function publicCivicPage(path: string) {
  if (/\/(?:history|review|settings|create|new|edit|watch|report|organize)(?:\/|$)/.test(path)) return false;
  return path === "/" ||
    /^\/(?:accountability|records|events|news|explore|decisions|officials|communities|community|community-priorities|community-pulse|issues|data-health|voting|voices|debates|groups|elections|candidates|organizations|take-action|legislation|petitions|polls|discussions|ballot-measures|initiatives|schools|representatives|top-issues|statements|credibility)(?:\/|$)/.test(path);
}
