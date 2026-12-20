# Nevada records on /records

## Daily operation

Civic Data Production is the only production writer. Its scheduled run restores the last worker checkpoint, runs the normal collection and compaction, runs the financial comparison tests and refresh, validates the generated file, saves the checkpoint and freezes the candidate. The existing release gates and live deployment check still apply. After the release ID matches, the job also compares the exact fingerprint of the rendered records page with the frozen candidate. The standalone Application Build runs these tests offline.

The refresh reads only the public seed, the restored comparison file, official public sources and one independent directory of state report links. It needs Python 3.10+, curl and pdftotext for document checks. No model key, browser session, personal directory, research folder or database login is needed. The job makes no outreach.

```sh
python3 -B scripts/records/test_refresh.py
python3 -B scripts/records/refresh.py
node --import tsx scripts/test-nevada-records.ts --runtime
```

The generated file is `data/generated/nevada-financial-records-runtime.json`. It is a worker and release artifact. Keep it out of Git. The cloud status file is `data/generated/nevada-records-status.json` inside the run's civic-data-reports artifact. Locally the status file defaults to `.local/nevada-records-status.json`. The status file is a diagnostic summary. A successful collection does not establish that a release went live.

For a bounded retry on the same evidence version, add `--only carson` or `--only washoe`. This retains the other ledger and the filing, role and minutes checks with their original timestamps. A failed retry retains the most recent verified or replayed evidence. For a repeatable offline run, use the two original downloads with preserved modification times. Write to a separate path so a replay cannot replace current production check times.

```sh
python3 -B scripts/records/refresh.py --replay .local/current \
  --output .local/replay-records.json --report .local/replay-status.json
```

After a production build, start the site on loopback and run `node scripts/records/check.cjs 3000` against that port to exercise all collections in an isolated Chromium session at mobile and desktop widths. Add `--preview` to save a self-contained read-only copy at `.local/nevada-records.html` with working tabs and outbound citations. Search requires the application. Verify the latest check dates on `/records` and `/records?section=payments` against the report and the deployed ID on `/api/data-release`.

## Reading the results

- The page compares the runtime and approved seed by SHA-256. A missing, malformed or obsolete overlay falls back to the dated review in `data/seed/nevada-checkbook-review.json` only if its seed hash also matches. The page explicitly labels this state. Automated publication checks still require the expected runtime fingerprint. An unavailable ledger retains its last successful check time and figures independently. A check more than two days old or a ledger with no postings in the past 14 days receives a stale warning.
- The scanner checks the original distributions and postings line by line, including split documents, signed credits and clearing details. Header drift, lost evidence, ambiguous allocations, voids, unexplained credits or a backwards coverage date hold the affected source. Inspect its reason before revising any rule. Check for fiscal year rollovers and archival changes before reducing a row floor.
- Washoe comparisons use exact vendor number and name, cost center, account, date after the decision, positive RE entries and posted clearing references. The comparison is provisional. Multiple packages may use the same code. For consulting amendments only the increase is compared to later activity. Contract-specific settlement needs a matching invoice, purchase order or application and evidence of payment.
- A pending grant needs one distinct cleared KR document within 90 days matching vendor, payee, district, account and cents. Duplicate candidates remove the proposed link. Unmatched activity stays in the review count. Do not add authorizations and postings together.
- In Carson City the reviewed evidence uses city distribution IDs, checks, invoice IDs, accounts and signed amounts. Additional lines need a paid, nonemployee City distribution with the reviewed vendor, contract number and account. Invoice-only cases stay fixed until fresh evidence is reviewed.
- The 11 commission candidate indexes include known superseded filings for change detection. A challenge, unmatched index or blocked host cannot confirm freshness. After a block, the other indexes wait for the next run. Check flagged forms for amendments before replacing a period. The six contractor documents and the primary PDFs for additional companies are checked against the reviewed bytes. Changed sources require page and role review. Pending minutes checks look for the correct dated meeting. Reconcile written minutes against the recording before changing a tally.
- The review date, the last successful check and the newest posting are different dates. These checks cover selected cases. They do not discover every new contractor, jurisdiction, meeting, invoice or owner.

## Updating reviewed evidence

The local research checkout can regenerate the public seed. Rebuild and review the evidence there first. Run `python3 -B scripts/export-nevada-records.py --check` to verify a byte-for-byte match. To approve new evidence, review source changes and exact identifiers, update the explicit evidence pins, projection and tests, then run the exporter without `--check`. Inspect the diff before publication. Preserve different company labels, office scopes, source links and dates. Keep drafts, personal contacts, unverified identities, local paths and request letters out of the public tree.

Changing the seed invalidates prior overlays. After inspecting both verified ledgers and every proposed link, save a reviewed baseline with `python3 -m json.tool --indent 2 --no-ensure-ascii data/generated/nevada-financial-records-runtime.json data/seed/nevada-checkbook-review.json`. Update the baseline evidence assertions in the public regression test as part of that review. A scheduled run never edits the seed. Reconcile every new match from the last successful report before promoting a replacement seed. Re-run the live comparison, tests, type checking and build. Failed coverage, site release or freshness checks must remain visible. Never relax a release loss threshold to publish a partial result.

## Minutes and campaign coverage

`/records?section=minutes` separates the three Carson City draft attachments from the Washoe calendar. The November 13 and 19 Board of Supervisors minutes carry signed December 17 approval pages. The four official vote tables match the corresponding drafts. The November 2 Planning Commission table remains provisional. A recommendation by the Planning Commission is one vote. An 11-item consent motion is also one vote. Neither a later agenda title nor a preprinted approval date establishes adoption.

The nightly job checks the Carson City archive, the source agendas and the latest eight qualifying agenda listings since December 15. It follows dated approval items to staff attachments and checks PDF headers, SHA-256, page numbers, participants and tallies. A newly discovered minutes link, a changed attachment or a new candidate document prompts review. For verified copies, the job checks the exact city clip, file digest, page headers, vote tables and approval date. If a vote or signature page lacks a text layer, it renders only that page with pdftoppm and uses Tesseract. A reviewer must inspect the page image before adding a new digest. The page range ends at the signed closing so appended public comments cannot add votes. A missing source stays unverified. To print the candidate URLs and hashes locally, run `python3 -B scripts/records/carson_packets.py`. Review final copies separately before updating any official vote. Washoe checks both candidate minutes PDFs and the county recording archive. The local coverage export cross-checks the five meetings in the pinned November and December supplement, including the first readings of bills 1965, 1966 and 1967. The item histories keep subsequent votes separate from the earlier agenda. An empty recording cell cannot clear an outstanding minutes gap.

`/records?section=campaigns` keeps the latest reviewed version for each period. The state index comparison still includes superseded versions for change detection. A challenge or an absent period in this review cannot establish that a candidate failed to file. The schedule checks compare receipts including refunds against line 8 and expenses against line 12. When the itemized schedule already equals the summary, adding lines 7 or 11 again would duplicate amounts.

To reproduce the supplement after local review, run `python3 -B scripts/records/export_coverage.py --check`. It validates the approved source hashes, all schedule totals, index attribution, 15 written actions and 89 agenda references. To change the evidence, review the source and public fields, update the pins and run the exporter without `--check`. The supplement has no payment overlay and must remain aligned with the original seed. Run the regression tests above before publishing. No personal contact data or unverified ownership claims belong in the supplement.

The LLC view separates state licensing roles and parent-company ownership from the identity of the filer. The nine primary documents in `data/seed/nevada-business-evidence.json` include licensing decisions, a grant application, a federal signature page and a firm biography. The nightly job compares each PDF to the reviewed SHA-256 and flags changes. A document absent from the last release has a pending check. Review supplemental links and unpinned biographies manually. Count source notes by exact filing name, keeping punctuation and account labels intact. Keep the Louisville entry for SWD separate from the same-name Nevada registry lead until the filer or a matching document resolves it. A parent shareholder or manager cannot be assumed to have authorized a particular contribution.

## Candidate links and unavailable sources

The reviewed profiles use the public 2026 candidate inventory. The exporter requires an exact ballot name, office, year and Washoe jurisdiction with one match. The public page also checks the candidate ID at render time. Never link by surname alone or reuse a candidate link for an official profile. The quarterly panel links to 61 selected 2026 forms. It shows figures only for forms identifying the Washoe office. The full schedule view retains earlier periods and office exceptions separately.

The statewide aggregate collector stops starting requests to an origin after HTTP 401, 403 or 429 during a run. Checks already in flight may complete. Deferred URLs keep their verified cache timestamps, use a separate deferral timestamp and do not count as fresh network attempts. A missing cache stays unavailable. The next run starts with a new set of provider checks. The financial coverage audit still reports incomplete freshness.

Use `npm run financials:nevada:test` and `node --import tsx scripts/test-nevada-records.ts` to test denial handling, retained dates, office selection and mismatched identities.

## December 18 source checks

- `data/seed/carson-minutes-watch.json` tracks open records by board, date, clip and the set of known minutes links. A dropdown can contain two documents. The separate district folder can publish approved minutes without changing the city archive. A changed link triggers review and leaves vote attribution untouched. Keep later approvals and staff reports in `references` or paired under `laterVotes`, outside the meeting’s own `documents`. For each reference, verify the board, item and page against the source PDF and record its SHA-256. A recommendation, an authorization and a payment are separate events. The May 27 recommendation comes from the July 2 staff report. The supervisors’ July 2 vote cannot supply the missing commission roll call.
- `data/seed/washoe-county-summaries.json` records the part of each decision supported by the county’s summary. Check the minutes before treating the whole motion or roll call as verified. For the December 8 school board meeting, compare the published text of document 77927 with the reviewed digest. The two item 2.15 motions share one spending limit.
- `data/seed/nevada-filing-review.json` records a dated check of the annual and quarterly state report links. For each index, sort the twice URL-decoded `syn` identifiers of the reviewed forms, join with `|` and compute SHA-256. The five earlier versions stay in the change check. Officer financial disclosures use the same web viewer and are outside this comparison.
- The county directory cross-check compares exact state report identifiers, filing dates and periods in one request. It can flag a changed list. It never supplies donations, resolves a missing quarter or replaces the state check.
- `data/seed/nevada-company-roles.json` lists roles observed in Nevada. Check the numbered registry links in order and compare the entity name, business ID, role, update date and active status. A date on an officer row is the registry update date. Ownership shares and control over the payment require separate evidence.
- Use `node --import tsx scripts/public-meetings-priority-sources-test.ts` to test Washoe county notices, the school portal, cancellations, dates and Sparks. The coverage audit reports when the only future dates come from a saved calendar. Once the review exceeds the audit’s age limit the check blocks again. Keep checking the live feeds.

## Checking the selected campaign reports

The state’s public report viewer can return an access challenge to the cloud collector. The dated contents check, automated state index check and comparison directory each answer different questions. Leave the automated status unchanged after a browser review.

1. Follow the state filing link on each report in the campaigns section, in report order. Exclude earlier versions from this comparison. Verify one unique state identifier per form. Stop at an incomplete page, a challenge, or a changed table layout.
2. Compare the filer, office, selected period, amendment flag and 13 summary amounts for each report. Expand every date and amount in multi-entry rows. Compare the listed names, date, value and applicable category or description for each monetary or in-kind receipt and expense. Check for new commitment rows. Do not export addresses, contact details, bank information or loan guarantees.
3. The December 18 comparison matched 70 selected reports, 910 summary amounts and 3,055 entries. The separate index check covered 11 commission candidates. It included five earlier versions. A matching form does not exclude a new version elsewhere.
4. The regression test ties the dated check to the public reports, schedule totals and LLC receipts. Review changes before updating the digest in `data/seed/nevada-filing-review.json`. Keep the original and amended SWD receipt together. The 2025 ResortStay receipt belongs to a different filing and office.

`data/seed/nevada-contributor-notes.json` holds dated comparisons with registry pages and browser-only filings. Only documents in `nevada-business-evidence.json` enter the company PDF polling count. The two Florida annual reports were read in the public viewer. Recheck their signature pages and file hashes before updating those notes.

For Carson City meeting 2979, review the signed city copy, approved changes, project P350506001 and an itemized invoice before matching a payment. The proposed difference between pipe sizes is included in the proposed cap. Keep the easements and check 911121130 separate. The meeting monitor tracks the appearance of minutes and compares each of the three packet PDFs against the reviewed copy. A change flags the source for review. Only a payment document with a project reference can confirm spending here.

### Carson City grant payments

The FY 2027 comparison covers checks for the program in Resolution 2026-R-17. The reviewed items in `data/seed/carson-grant-review.json` use the ledger posting date, issue date and clearance date separately. Group the six invoices by check before comparing each total with its register entry. The annual limit is part of the three-year authorization. A program match cannot establish the resolution number from a ledger entry alone.

The nightly runtime check flags later posting dates. The site keeps the date of the last detailed review visible. To verify a new export, download the [city ledger](https://carsoncity.spending.socrata.com/api/ledger.csv) and the [September](https://carsoncity.granicus.com/services/legistar/download/pdf/4349316/Ratify_the_Bills_Backup.pdf) and [October](https://carsoncity.granicus.com/services/legistar/download/pdf/4407424/Ratify_the_Bills_Backup.pdf) registers. Run `python3 scripts/verify-carson-grants.py ledger.csv september.pdf october.pdf` with Poppler installed. This read-only check rejects changed or repeated invoices, altered registers and newer postings that need review. Recheck payment splits, new program accounts and clearance evidence before advancing the reviewed date.

## Additional source checks

### Eureka County

The [December 1 calendar, page 39](https://www.eurekacountynv.gov/media/ojebmkq5/12-1-26-euco-bocc-agenda-and-backup.pdf#page=39) lists 24 commission dates for 2027. The [minutes in the December 15 packet, page 14](https://www.eurekacountynv.gov/media/2fglebsh/12-15-26-bocc-agenda-and-backup.pdf#page=14) record separate 3–0 votes for January 4 and the calendar. Treat the latter as draft minutes. Retain both PDF hashes in `data/seed/eureka-calendar-observations.json`. Read only the meeting date column. Deadline columns, inferred weekdays and times in URLs cannot supply events.

The nightly reader also checks the [county homepage](https://www.eurekacountynv.gov/). With the event viewer unavailable, an active board card must agree with the reviewed date, title and event link. A canceled date can fall outside the approved schedule. Count it only as a cancellation. Show the date of review for calendar-only plans. They have no agenda, attendance, start time or votes. An individual notice takes priority. Check for conflicting notices before merging two records. Exercise archive failures, duplicate cards and replacement with `node --import tsx scripts/public-meetings-priority-sources-test.ts`.

### Campaign activity

The state index, the comparison directory of filing links and the [independent activity dataset](https://nevadacampaigncontributions.com/data/candidates.json) are separate checks. The last one covers the four candidates missing from the link directory and the profile containing Duncan’s earlier Sparks reports. Its counts span all periods. It cannot establish the current office, filing status or a missing quarter. Compare exact profile ID, label, slug, office, transaction counts and amounts in cents against `data/seed/nevada-activity-watch.json`. Only the status enters the runtime. A change or duplicate triggers review. A blocked or incomplete dataset leaves the check unavailable. Never copy those figures into a filing.

For the December 18 comparison, match dates with multiplicities and compare counts and aggregate amounts against selected itemized schedules. Directory pages round individual amounts. One April 28 name omits a middle initial. For Yriarte the Q1 and Q2 small receipts total $615 plus $250 and the small expenses total $445.77 plus $164.88. The annual schedule already includes the corresponding annual amounts. For Holt-Still the scheduled amounts already reach the report totals. Recheck both the state indexes and reports before changing either Q3 status. Run `python3 -B scripts/records/test_refresh.py` and `node --import tsx scripts/test-nevada-records.ts --runtime`.

### Carson City on December 3

Compare the [joint agenda](https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=2979) with the [city broadcast](https://www.youtube.com/watch?v=9i206PBCZyY&t=2408s). The captions place the agreement motion at 40:08, its tally at 44:31–44:42, the easement vote at 48:25–48:42 and the health minutes approval at 1:32:06–1:32:19. Keep all three separate from verified written outcomes and individual voting records. Recheck both boards when the archive changes. The September document’s conflicting closing text still needs review.

### Calendar entries and related meeting evidence

The commissioners’ April 29, 2026 calendar entry 1409706 has no supporting documents. The [treasurer’s archive](https://www.washoecounty.gov/treas/Washoe_County_Investment_Committee/index.php) identifies an Investment Committee meeting at the same hour. Keep the committee’s plan change, recorded dissent and later approval evidence separate from the commission. Check the April Word minutes under item 4, July draft under item 3 and adopted plan on PDF pages 9 and 25. The April source still carries a pending approval watermark. The July copy is itself a draft.

For each Carson City reference in `data/seed/nevada-meeting-references.json`, compare the agenda number and seconds against the index point in that clip’s public Granicus player. Verify the linked player seeks to the same second. Its clock differs from Carson TV’s. Each link establishes where an item begins. Verify outcomes and individual votes against the correct body’s minutes.

### Directly checked quarterly reports

Open [/records/state-filings](https://www.directyourdemocracy.com/records/state-filings). The December 20, 2026 review matched 104 distinct Secretary of State forms for 41 candidate and office pairs. The 47 Washoe forms overlap the earlier review. The other 57 forms identify legislative offices. Among 154 distinct official links in the original set, 50 lacked a reliable match. Unmatched links never supply amounts. The totals are for individual quarters and do not establish donor identity.

For a manual replay, follow the source URL in [/api/state-filings](https://www.directyourdemocracy.com/api/state-filings) or use [Nevada’s public search](https://nvsos.gov/SOSCandidateServices/AnonymousAccess/CEFDSearchUU/Search.aspx). Match the candidate checkbox, name, office, district, selected quarter, filing stamp and amended flag. Compare the 12 “This Period” amounts with the integer cents in `data/seed/nevada-sos-observations-2026.json`. Lines 1 through 7 sum to line 8 and 9 through 11 sum to line 12. An archived extraction time cannot establish a download date. The state form ID, normalized across URL encoding variants, prevents double counting a legislator with a second profile.

The existing full cloud run rotates through up to 12 eligible Nevada forms per Pacific day with a 90-second budget. The directory supplies links only. A source denial stops the batch and pauses direct access for 23 hours. The worker checkpoint preserves validated projections, dates, pending conflicts and attempt history. Keep the original review date on transcriptions. Compare the number verified in this collection, unmatched links, deferrals and source status in [/api/data-health](https://www.directyourdemocracy.com/api/data-health). Suspect versions stay out of the state table. A successful release can have partial source coverage.

### Replaying the Carson City payment comparison

With Python 3 and Poppler installed, run `python3 -B scripts/records/carson_register.py --series` from the repository root. The check uses a temporary [city ledger](https://carsoncity.spending.socrata.com/api/ledger.csv) and discovers the accounts payable register attachments from the Board of Supervisors agendas. The scheduled job reuses its checked ledger and agendas. The worker checks each staff report amount, the PDF reconciliation totals, issue dates, voids and duplicate check numbers. Compare the output with the Carson series under `health.ledgers` in the health download. Repeated runs can have different check times. For unchanged sources, compare the ledger row hash, each attachment hash, date windows, status counts and cents. The reviewed December baseline pins three PDF hashes. A correction, missing active period, overlapping range or search beyond 36 agendas or 12 registers requires review.

The figures cover checks issued strictly after the latest ledger posting, excluding numbers already in that ledger. Each clearing status is as of the report date. Gaps include weekends. No invoice, payroll, vendor-to-contract assignment or change in annual spending follows from these aggregates. When the cutoff changes the job recomputes the overlap. A failed refresh may display saved evidence only for its original cutoff.

Run `npm run financials:nevada:test`, `npm run dataops:release:test`, `node --import tsx scripts/test-nv-sos-documents.ts`, `python3 -B scripts/records/test_refresh.py` and `node --import tsx scripts/test-nevada-records.ts` offline. From the matching frozen candidate, run `node --import tsx scripts/records/verify-live.ts https://www.directyourdemocracy.com` to compare the full filing projection and links, register links and counts, records and timeline digests with the deployed site.
