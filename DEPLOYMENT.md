# Direct Democracy Deployment Notes

For the current shareable demo, use [README.md](/Users/eliscislowicz/Desktop/Personal/Direct%20Democracy%20Codex/README.md) as the primary setup guide.

## Demo deployment highlights

- The app is prepared as an iPhone-friendly PWA-style Next.js demo.
- Seeded users and cookie-backed state are intended to remain usable in the deployed prototype.
- Demo mode can stay enabled in production by setting:

```bash
NEXT_PUBLIC_ENABLE_DEMO_MODE=true
```

## PWA assets

- `app/manifest.ts`
- `app/layout.tsx`
- `public/apple-touch-icon.png`
- `public/icon-192.png`
- `public/icon-512.png`

## Early tester guidance

On iPhone Safari:

1. Open the deployed URL.
2. Tap Share.
3. Choose `Add to Home Screen`.
4. Launch Direct Democracy from the home screen for the standalone app-like experience.


## Meeting data delivery

Git deployments require **Settings → Git → Git Large File Storage (LFS)** enabled in the Vercel project. This downloads the full large civic JSON files instead of pointer text. After enabling it, use a new deployment; see [Vercel's Git LFS documentation](https://vercel.com/docs/project-configuration/git-settings#git-large-file-storage-lfs). Local/CLI deployments require `git lfs pull` before building or uploading.

See [meeting operations](docs/meeting-operations.md) for acquisition and [launch operations](docs/launch-operations.md) for the cloud worker, durable checkpoints, validated release publication, environment settings and recovery. `vercel.json` restores the selected civic runtime release before building when `CIVIC_DATA_RELEASE_ENABLED=true`. Verify the resulting hash through `/api/data-release`; a local collection or successful build alone does not establish public freshness.

Use Node 24 for the application and DataOps CLI. Run `npm run dataops:runtime:compact` after civic generation and before building. After `npm run build`, run `npm run meetings:bundle:audit` to verify compact meeting evidence is packaged and worker PDF/text caches are excluded. Keep this check when adding new generated-data readers.

Builds package large decision, relationship, vote, political-ad, project and case datasets as lossless gzip copies. Readers retain the original schemas and prefer fresh worker JSON when present. Do not remove evidence or reduce record counts to satisfy function-size limits; verify compressed-only readers and the bundle against the current cloud release, not only older repository data.

Financial coverage is serialized before its exact-byte audit. Runtime compaction must preserve `nevada-financial-coverage.json` unchanged, including older pretty-printed snapshots: rewriting it after audit invalidates `coverageSha256` and blocks publication. `npm run dataops:release:test` exercises audit → compaction → release validation and still rejects altered amounts. Finance collector, financial helper and packaging changes trigger a full cloud refresh on main, with the same single-writer lock as scheduled runs.

Verify uploaded source bytes as well as local tests. If Git API tools are used instead of a normal git push, fetch the resulting commit and compare every uploaded blob hash with the tested local file **before** moving main. A successful API response is not proof of a complete upload. Then verify Application Build, civic publication, and the exact public `/api/data-release` identity separately. Provider access failures remain explicit freshness gaps; a successful deployment does not establish that restricted Nevada finance sources refreshed.

### Reproduce a source check

The daily worker summarizes blocked providers and payment dates in the run summary. A successful deployment can still have incomplete sources. The public endpoints `/data-health` and `/api/data-health` show that distinction and show an overdue warning after 36 hours without a new release. The 14-day checkbook warning measures the latest posting against the release date. A separately reconciled payment register never moves that posting date forward.

To replay a run, check out its source commit, install dependencies with `npm ci` and extract the GitHub Actions artifact named `civic-release-candidate-<run-id>` outside tracked files. Run `npm run --silent dataops:health -- /path/to/extracted-candidate` in the checkout. The directory must contain manifest.json and data/generated. This reads no credentials and requires no database. It validates the candidate manifest and hashes each report used. For the same generation, compare the health object and creation time against `/api/data-health`. The final storage mapping can change the candidate ID. The deployed ID must match `/api/data-release`. The publication job checks both the final ID and reported evidence. Preserve the candidate or the immutable storage release for later checks. Never commit those working files.

Run `npm run dataops:release:test` for offline safeguards. To recheck specific Carson City registers against the official supporting documents, use `python3 -B scripts/records/carson_register.py 2949 2974 2988` with Poppler installed. These are the October through December 2026 meeting clip IDs. This command fetches public documents into temporary storage and returns aggregate results and source hashes. A listing in a third-party election directory remains a lead until the actual filing has been checked for identity, office and reporting period.
