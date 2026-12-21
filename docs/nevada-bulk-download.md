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
