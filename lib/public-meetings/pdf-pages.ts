/** Poppler emits a form feed after every page, including blank scans. A
 * missing or extra separator makes page-level matching unsafe. */
export function popplerPages(text: string, pageCount: number | undefined | null) {
  if (!validPageCount(pageCount)) return null;
  const pages = text.split("\f");
  if (!pages.at(-1)?.trim()) pages.pop();
  return pages.length === pageCount ? pages : null;
}

export function validPageCount(count: unknown): count is number {
  return typeof count === "number" && Number.isSafeInteger(count) && count > 0 && count <= 100_000;
}

/** Match the native worker's minimums. A page number, repeated header or
 * sparse hidden text layer is not sufficient reason to skip scan recovery. */
export function substantivePdfPage(text: string) {
  if (/\0|^\s*%PDF-/i.test(text) || text.replace(/\s/g, "").length < 300) return false;
  const words = (text.toLowerCase().match(/\p{L}[\p{L}\p{M}'’-]{2,}/gu) ?? []).filter(word => word.length <= 64);
  return words.length >= 40 && new Set(words).size >= 20;
}

/** The OCR ledger and sidecar are committed separately. Only use page
 * numbers when the ledger reproduces exactly the sidecar we actually read. */
export function verifiedOcrPages(results: unknown, pageCount: unknown, sidecar: string) {
  if (!validPageCount(pageCount) || !Array.isArray(results) || !results.length || results.length > pageCount) return null;
  const pages = new Map<number, string>();
  let previous = 0;
  for (const result of results) {
    if (!result || !Number.isSafeInteger(result.page) || result.page <= previous || result.page > pageCount
      || typeof result.text !== "string" || /[\f\0]/.test(result.text)) return null;
    pages.set(result.page, result.text);
    previous = result.page;
  }
  return [...pages.values()].filter(Boolean).join("\n\n") === sidecar ? pages : null;
}
