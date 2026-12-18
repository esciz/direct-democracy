# Nevada records on /records

## Daily operation

Civic Data Production is the only production writer. Its scheduled run restores the last worker checkpoint, runs the normal collection and compaction, runs the financial comparison tests and refresh, validates the generated file, saves the checkpoint and freezes the candidate. The existing release gates and live deployment check still apply. After the release ID matches, the job also compares the exact fingerprint of the rendered records page with the frozen candidate. The standalone Application Build runs these tests offline.

The refresh reads only the public seed, the restored comparison file and official public sources. It needs Python 3.10+, curl and pdftotext for document checks. No model key, browser session, personal directory, research folder or database login is needed. The job makes no outreach.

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

After a production build, start the site on loopback and run `node scripts/records/check.cjs 3000` against that port to exercise all collections in Chrome at mobile and desktop widths. Add `--preview` to save a self-contained read-only copy at `.local/nevada-records.html` with working tabs and outbound citations. Search requires the application. Verify the latest check dates on `/records` and `/records?section=payments` against the report and the deployed ID on `/api/data-release`.

## Reading the results

- The page compares the runtime and approved seed by SHA-256. A missing, malformed or obsolete overlay falls back to the dated review in `data/seed/nevada-checkbook-review.json` only if its seed hash also matches. The page explicitly labels this state. Automated publication checks still require the expected runtime fingerprint. An unavailable ledger retains its last successful check time and figures independently. A check more than two days old or a ledger with no postings in the past 14 days receives a stale warning.
- The scanner checks the original distributions and postings line by line, including split documents, signed credits and clearing details. Header drift, lost evidence, ambiguous allocations, voids, unexplained credits or a backwards coverage date hold the affected source. Inspect its reason before revising any rule. Check for fiscal year rollovers and archival changes before reducing a row floor.
- Washoe comparisons use exact vendor number and name, cost center, account, date after the decision, positive RE entries and posted clearing references. The comparison is provisional. Multiple packages may use the same code. For consulting amendments only the increase is compared to later activity. Contract-specific settlement needs a matching invoice, purchase order or application and evidence of payment.
- A pending grant needs one distinct cleared KR document within 90 days matching vendor, payee, district, account and cents. Duplicate candidates remove the proposed link. Unmatched activity stays in the review count. Do not add authorizations and postings together.
- In Carson City the reviewed evidence uses city distribution IDs, checks, invoice IDs, accounts and signed amounts. Additional lines need a paid, nonemployee City distribution with the reviewed vendor, contract number and account. Invoice-only cases stay fixed until fresh evidence is reviewed.
- The 11 commission candidate indexes include known superseded filings for change detection. A challenge, unmatched index or blocked host cannot confirm freshness. After a block, the other indexes wait for the next run. Check flagged forms for amendments before replacing a period. The six business PDF checks compare against the reviewed bytes. Changed sources require page and role review. Pending minutes checks look for the correct dated meeting. Reconcile written minutes against the recording before changing a tally.
- The review date, the last successful check and the newest posting are different dates. These checks cover selected cases. They do not discover every new contractor, jurisdiction, meeting, invoice or owner.

## Updating reviewed evidence

The local research checkout can regenerate the public seed. Rebuild and review the evidence there first. Run `python3 -B scripts/export-nevada-records.py --check` to verify a byte-for-byte match. To approve new evidence, review source changes and exact identifiers, update the explicit evidence pins, projection and tests, then run the exporter without `--check`. Inspect the diff before publication. Preserve different company labels, office scopes, source links and dates. Keep drafts, personal contacts, unverified identities, local paths and request letters out of the public tree.

Changing the seed invalidates prior overlays. After inspecting both verified ledgers and every proposed link, save a reviewed baseline with `python3 -m json.tool --indent 2 --no-ensure-ascii data/generated/nevada-financial-records-runtime.json data/seed/nevada-checkbook-review.json`. Update the baseline evidence assertions in the public regression test as part of that review. A scheduled run never edits the seed. Reconcile every new match from the last successful report before promoting a replacement seed. Re-run the live comparison, tests, type checking and build. Failed coverage, site release or freshness checks must remain visible. Never relax a release loss threshold to publish a partial result.
