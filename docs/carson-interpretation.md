# Carson City interpretation pilot

See the [first 50-item review](carson-review-50.md) for the later December 13 coverage counts, draft briefs and remaining source checks.

The goal is to tell residents what would change, who could be affected, what the money means, what the board actually decided and what remains open. Start with regular, standalone Board of Supervisors meetings. Evaluate joint sessions, Planning Commission and school district formats separately before expanding.

## Local review

Use the worker archive with Node 24, Poppler (`pdfinfo` and `pdftotext`) and installed project dependencies. The commands below run offline.

```sh
npm run carson:brief:test
npm run carson:brief -- 2026-03-19 17.a --inspect
npm run carson:brief -- 2026-03-19 17.a --example
npm run carson:brief -- 2026-03-19 18.a --example
```

Inspection shows the page excerpts prepared for a potential model request. Examples are AI-assisted editorial reference drafts, checked against the local originals. The CLI verifies the selected body, meeting, source ownership, hashes, PDF page count, item number, report date and title. It limits the staff report to four pages with an explicit closing boundary. Attachments, scanned text, split agenda headings and ambiguous meeting matches need separate review. Missing or ambiguous minutes cannot support a decision. The input includes only the uniquely bounded motion through its formal result from the minutes. Public comment and named roll calls are outside that window.

## Optional metered trial

Only an explicit `--generate` invocation with a server-side `OPENAI_API_KEY` can make a paid call. The key comes from the process environment. Do not put it into a browser variable, command argument, checked-in file or logs. Review the inspection output first. The model receives the date, item and selected text of public documents. Basic contact filtering is limited and names can remain. Never use private submissions or voter data.

```sh
npm run carson:brief -- 2026-03-19 17.a --generate
```

This invokes the OpenAI Responses API with a pinned GPT-5.4 mini version, a strict JSON schema, no tools and `store: false`. Each request is limited to 40,000 serialized bytes and 1,800 output tokens. There are ten attempts per local working directory, including failures. The ledger is local to `.local/carson-interpretation` and does not set a provider billing limit or follow a fresh checkout. No automated jobs use this mode. The fingerprint includes the request, source versions and meeting. A valid cached draft reuses no additional paid calls. Changed evidence creates a new fingerprint.

All outputs are drafts. The validator rejects uncited claims, quotations absent from the cited page, unsupported numeric tokens and mismatched decision evidence. It cannot verify meaning. For instance a sentence can cite the right amount and still confuse estimated debt service with authorized spending. Keep the public rules-based brief until a reviewer checks the complete original and resolves any corrections. No model text or vote attribution enters public data through this pilot.

## Review set and expansion criteria

The September local archive has 16 January–August 2026 regular meeting dates including joint sessions. February 19 has two clips sharing a packet. Count the duplicate once for coverage and hold ambiguous associations for review. Fourteen distinct packets total 7,986 pages. The August 6 and August 20 packet gaps belong in the coverage report even when an agenda is present. This is a benchmark inventory, not a count of supported automatic imports.

| Check | Expected result |
| --- | --- |
| March 19, item 17.a | Distinguish utility assistance from a guaranteed payment. Find the correction from 2026-7 in the proposed motion to 2026-6 in the minutes. Check lease restrictions and funding availability in the ordinance attachment separately. |
| March 19, item 18.a | The vote concerns due diligence and negotiations. The borrowing and debt service figures are estimates. The motion requires a proposed agreement to return. |
| March 19, item 15.a | Distinguish authorization to apply for grants from a grant award. Keep the local match separate. |
| July 2, scanned minutes | OCR recovered the meeting header on December 13. The file still has sparse pages. Public comments in attachments cannot establish a decision. |
| Revised or missing document | Invalidate affected drafts, preserve earlier evidence and leave the result unresolved until rechecked. |

For the first 50 items, select a mix of routine and contentious business, consent agendas, split votes, changes from the proposed text and incomplete records. Have a person check each claim against its source. Count missing evidence, abstentions by the model, editorial corrections and review time separately. Require a traceable source for every displayed fact and no unresolved errors in votes, amounts or decision status before public use. Measure how many visitors can explain the action and find the original within a minute.

A future reviewed publication path should attach drafts to stable meeting and item IDs, invalidate approvals on evidence changes, and allow corrections. Track later actions on the same issue. Keep official actions and the community Vote separate.
