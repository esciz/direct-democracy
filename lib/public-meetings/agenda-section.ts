/** A complete, contiguous agenda at the front of a packet, not embedded minutes.
 * Fail closed if numbering is missing/repeated or the closing boundary is absent.
 * Callers must independently prove that this text is native, not merged OCR.
 */
export function nativeAgendaRange(text: string): { text: string; firstPage: number } | null {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\f/g, "\n\f\n").split("\n");
  const first = lines.findIndex(line => /^\s*1[.)](?:\s|$)/.test(line));
  if (first < 0 || first > 50) return null;
  const header = lines.slice(0, first).join("\n");
  // The Carson City public-comment notice can wrap immediately before
  // "minutes of the meeting". Only join that specific sentence for this test.
  const heading = header.replace(/(for inclusion or reference in the)[ \t]*\n[ \t]*(minutes of the meeting, your public comment)/gi, "$1 $2");
  if (/^\s*(?:(?:draft|approved|regular meeting)\s+)?minutes(?:\s+of\b|\s*$)|^\s*(?:members )?present\s*:/im.test(heading)) return null;
  const closing = /^(?:for possible action\s*:\s*)?(?:to )?adjourn(?:ment)?\b/i;
  // Some district packets open with a numbered workshop discussion.
  // Require both calls to order and an explicit regular agenda at item 2.
  const workshop = /^\s*CARSON CITY SCHOOL DISTRICT\s*$/im.test(header) &&
    /^\s*SCHOOL BOARD MEETING\s*$/im.test(header) &&
    /CALL BOARD WORKSHOP TO ORDER\s*[–-]\s*\d{1,2}:\d{2}\s*[AP]\.?M\.?\s*$/i.test(header) &&
    /^1\.\s+Round table discussion among Board Members and Staff\b/i.test(lines[first].trim()) &&
    /\bdiscussion only[;,]\s*no action\.\s+•\s+.{1,450}?\s+CALL BOARD MEETING TO ORDER\s*[–-]\s*\d{1,2}:\d{2}\s*[AP]\.?M\.?\s+2\.\s+Adoption of the Agenda\b/i
      .test(lines.slice(first, first + 12).join(" "));
  // Carson publishes one continuous numbered agenda for some joint sessions.
  // An adjournment can close one board while the next item resumes another.
  const joint = header.replace(/\s+/g, " ").match(/\bCARSON CITY CONSOLIDATED MUNICIPALITY NOTICE OF THE MEETING OF THE (BOARD OF SUPERVISORS AND (?:BOARD OF HEALTH|REDEVELOPMENT AUTHORITY)|GROWTH MANAGEMENT COMMISSION AND PLANNING COMMISSION)\b/i)?.[1].toLowerCase();
  let ordinal = 0;
  for (let i = first; i < lines.length; i++) {
    const match = lines[i].trim().match(/^(\d+)[.)](?:\s+(.+))?$/);
    if (!match) continue;
    // A line-wrapped case ID such as (MPA-2026- followed by 0009) is
    // part of the item above it. Keep the original lines for citations.
    if (/^\d{4}\)/.test(lines[i].trim()) && /\([A-Z]{2,6}-20\d{2}-$/.test(lines[i-1]?.trim() ?? "")) continue;
    if (Number(match[1]) !== ++ordinal || ordinal > 80) return null;
    // Granicus HTML often puts the item number and its title on different lines.
    let end = i;
    if (!match[2]) {
      do { end++; } while (end < lines.length && !lines[end].trim());
    }
    const title = match[2] ?? lines[end]?.trim() ?? "";
    if (ordinal === 1 && !workshop && !/^(?:(?:adoption|approval) of (?:the )?agenda|call (?:the meeting )?to order)\b/i.test(title)) return null;
    if (!closing.test(title)) continue;
    if (joint) {
      const [primary, partner] = joint.split(" and ");
      // Bound the gap to a board label or the published timing instruction.
      // Never reach across another notice, staff report or minutes attachment.
      const next = lines.slice(end + 1, end + 8).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (/^the following items will not be heard before \d{1,2}:\d{2} [ap]m$/.test(next[0])) next.shift();
      if (next[0] === partner || next[0] === partner + " agenda") next.shift();
      // A printed footer can split "Board of Health" around the date.
      const footer = next[0]?.match(/^board of supervisors and board of ([a-z]+ \d{1,2}, 20\d\d)$/);
      if (partner === "board of health" && footer && next[1] === "health" &&
          header.replace(/\s+/g, " ").toLowerCase().includes(footer[1])) next.splice(0, 2);
      const start = next[0]?.match(/^(\d+)[.)](?:\s+(.*))?$/);
      const opening = start?.[2] || next[1];
      if (start && Number(start[1]) === ordinal + 1 &&
          (opening === "call to order - " + partner ||
            (opening === "reconvene as the " + primary && title.toLowerCase().endsWith("adjourn as the " + partner)))) continue;
    }
    // Joint sessions may adjourn one body, then call the next body to order.
    if (/\badjourn as\b/i.test(title) && lines.slice(end + 1, end + 50).some(line =>
      new RegExp(`^\\s*${ordinal + 1}[.)]\\s+call (?:the meeting )?to order\\b`, "i").test(line))) continue;
    if (ordinal < 3) return null;
    return { text: lines.slice(first, end + 1).join("\n"), firstPage: header.split("\f").length };
  }
  return null;
}

export function completeNativeAgendaSection(text: string): string | null {
  return nativeAgendaRange(text)?.text ?? null;
}

/** Remove an independently aligned presenter column from TITLES only.
 * Original evidence is never changed. Require several person-like cells in the
 * same right-hand column; ordinary multi-space text is not enough evidence.
 */
export function agendaTitleText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cells = lines.flatMap(line => {
    const match = line.match(/ {2,}((?:(?:Dr|Mr|Ms|Mrs)\. )?[A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+){1,3})\s*$/);
    if (!match) return [];
    const column = line.lastIndexOf(match[1]);
    return column >= 60 && column <= 110 ? [{ name: match[1], column }] : [];
  });
  const aligned = cells.filter(cell => cells.filter(other => Math.abs(cell.column - other.column) <= 5).length >= 3);
  if (aligned.length < 3) return text;
  return lines.map(line => {
    const cell = aligned.find(cell => line.trimEnd().endsWith(cell.name) && Math.abs(line.lastIndexOf(cell.name) - cell.column) <= 5);
    if (!cell) return line;
    const left = line.slice(0, line.lastIndexOf(cell.name)).trimEnd();
    return left.trim().length >= 10 ? left : line;
  }).join("\n");
}
