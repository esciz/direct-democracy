# Nevada campaign finance downloads

The Secretary of State directs campaign finance requests to [Your Reports](https://www.nvsos.gov/SOSServices/DataDownload/YourReports.aspx). Use an authorized state account for that portal. [Transparency USA's Nevada data notes](https://www.transparencyusa.org/data-explanation-for-nevada) describe the six campaign finance tables and differences between transaction sums and filed totals. File layouts can change. The current portal choices and any charges must be checked in the account.

Select campaign finance for the full reporting period needed, including filings and amendments. If available, download the full original ZIP containing candidates, groups, reports, contacts, contributions and expenses. Keep it in a private folder outside the repository. Record the source, export time, filters and coverage period alongside it. Preserve the original download without opening and resaving its tables.

## Check the download locally

Run from the repository root with the original file's path. Both commands operate offline.

```sh
python3 -I -B scripts/nv-bulk-preflight.py "/private/path/CampaignFinance.zip"
npm run financials:nevada:bulk -- "/private/path/CampaignFinance.zip"
```

Run the second command after the first returns `layout_sampled`. The preflight checks the container, six table names and one record from each of the five tables used for comparison. It does not open the contacts table. A matching fingerprint identifies the bytes that were checked. It cannot establish origin or completeness.

| Preflight result | Next action |
| --- | --- |
| `web_page_or_markup` | The file may be a sign-in or access page. Obtain the original export in the portal. |
| `zip_required` or `unsupported_archive` | Check for a partial file or a different export format. Keep separate CSVs separate for schema review. |
| `unexpected_table_set` or `unrecognized_*_layout` | Keep the file private for a parser update. Record the status without posting contents, names or contact details. |
| `layout_sampled` | Run the full comparison and check that its archive fingerprint agrees. |

The full comparison reports balanced, different, ambiguous and unmatched counts. It cannot change official totals or update a live retrieval timestamp. A sample layout pass alone is insufficient to import data. See [private archive and scheduled comparison](nevada-records.md#state-viewer-and-bulk-comparison) for the existing optional storage workflow. That job rechecks a specific retained export. It cannot obtain later state downloads automatically. Keep account credentials and browser sessions out of the workflow.

Run `python3 -I -B scripts/test-nv-bulk-preflight.py` for synthetic fixtures, including malformed files and schema changes.

## Repeating the checks in another jurisdiction

Start with the agency that publishes the filings. For Nevada, the state portal is the first external stop after the local duplicate check. Look up earlier orders before starting a download. A missing schedule goes back to the original public form. It does not justify reordering an entire database. Account-specific acquisition stays separate from the offline comparison.

The optional [funding comparison](../scripts/records/funding_paths.py) is a pure Python component. It has no file, browser, account or network access. Use one instance per authority and verified release. The public archive checker continues to omit the contacts table. Only an authorized private adapter should obtain the small selection of fields needed for the funding comparison.

1. Verify the source, date, cycle, original file hash, table layouts and review inventory. Require one current version per recipient and period. Retain superseded filings separately to test amendment histories.
2. Supply a dictionary of `Recipient` values with keys scoped by candidate or group. Pass `local=True` only for a known local jurisdiction. Exclude disputed offices, groups, unknown districts and state filing authorities from local comparisons.
3. Supply `Edition` values keyed by report. Use the optional form index only for a strict original-form match. A candidate series, matching dollar total or similarly spelled business cannot supply a missing identity.
4. Before calling `FundingPaths.add`, verify transaction uniqueness, report ownership, period, date and monetary category. Pass exact signed integer cents and a contact key scoped to this release. Never combine release-local identifiers across states or months. Keep in-kind items and promises separate from cash.
5. Call `summarize` with a private lookup of `Name` values. Set the entity-field flag only when the source supports that interpretation. Compare possible registry names separately. Spelling, management roles and shared recipients cannot establish the ownership of funds.
6. Keep review cards private. They contain reported names, recipient histories and positive cash amounts. Only publish fields that passed a separate source and privacy review. Record missing schedules and conflicting evidence independently of the download status.

Run `python3 -I -B scripts/records/test_funding_paths.py` for synthetic cases or `npm run dataops:release:test` for the release tests. A new state needs its own schema, version and date checks, plus examples of corrected, duplicated, missing and conflicting records. The module alone cannot certify a new jurisdiction.

## Daily verification without a desktop

The [filing watch](../.github/workflows/quarter-watch.yml) compares a rotating selection of public SOS schedules with an immutable reference in the project's private store. The worker can run while the desktop is off. Only storage operations receive the existing storage credential. The anonymous source reader gets no account, email access or authenticated browser session.

- The reference contains a version, date and one pair of SHA-256 digests per public filing. Bind each sorted list of transaction categories, ISO dates and signed integer cents to its exact public report identity with `schedule_watch.fingerprint`. Preserve repeated entries. Check the full list against the original summaries and the independently obtained export before approving a reference.
- Keep the original files and lookup keys out of source control. Provision a private digest-only reference with the existing immutable seed writer, verify readback, and update the workflow pin only after the coverage set equals the reviewed quarterly baseline. Changing the reference starts a separate comparison history. A new state or reporting cycle needs its own reviewed baseline and source adapter.
- The daily job selects at most six due reports, rotates untried reports first and stops the schedule batch after the first access or parsing failure. Successful reports are due again in 28 days. Failed checks and differences become due in seven days. The private checkpoint distinguishes each attempt from the last successful observation. A push after the daily checkpoint runs a single read-only check without replacing that checkpoint.
- An unavailable portal, partial table, version change, or different entry requires review. The monitor never revises the reference, infers a race or orders a new ZIP. Keep authenticated acquisition and its duplicate guard separate.

The default viewer omits itemized data. Schedule mode projects only the date and amount columns from six tables into the isolated parser. The cloud checkpoint retains comparison status only. Run the offline suites in the workflow, plus `node scripts/research/test-quarter-viewer.mjs --archive-fixtures` from a full checkout for an additional regression against public forms.

The release comparison and live availability are separate checks. The workflow pins one commitment derived from the verified export. For each selected report, derive its schedule fingerprint independently from its current export rows. Hash the canonical JSON tuple of the string `nv-verified-release-v1`, release month and the mapping of report keys to fingerprints with `schedule_watch.digest`. The cloud runner recomputes the commitment from the reviewed public schedules. Agreement verifies the dated set only. Access challenges stop the live batch, leave the last observation intact and are logged separately from data differences.
