# Direct Democracy

Direct Democracy is a shareable Next.js civic prototype helping residents find the local meetings where decisions happen, understand the agenda, and learn how to participate. Recurring voting connects those decisions to a community signal.

The [meeting-first launch plan](docs/meeting-first-launch-plan.md) defines the Carson City pilot, the work required before launch, and a grassroots path from the first 25 residents to a repeat-use audience. The public home and Meetings navigation lead into school board, planning/zoning, committee, and city/county discovery. Browsing public records does not require an account; participation guides link to the host and explicitly identify unconfirmed details. These interface improvements do not certify current coverage or production readiness.

Long term, Direct Democracy is being built as a citizen-first civic platform with a possible future nonprofit public layer and a separate for-profit GovCRM workflow layer. Both may use a shared civic graph, but public civic records must remain source-attributed, reviewable, and protected from government customer manipulation.

This repo is intentionally set up as a seeded prototype:
- no production voter-verification backend is required
- the demo runs from mock data plus cookie-backed state
- demo profile switching can stay enabled in a public Vercel deployment

## What this demo is for

Use this build to share the product with early testers by URL, especially on iPhone Safari as a PWA-style experience.

It is not yet a production-grade verified-voter release.

## Carson City interpretation pilot

The [local review pilot](docs/carson-interpretation.md) connects a proposal to its staff report and recorded motion. With the PDF archive present, run `npm run carson:brief -- 2026-03-19 17.a --example` to check a reference brief offline. Scheduled collection, public event pages and the Vote queue do not use model output.

## Nevada roadmap

The statewide Nevada coverage plan lives in [docs/nevada-statewide-roadmap.md](docs/nevada-statewide-roadmap.md). It defines the Phase 1 launch jurisdictions, statewide and federal layers, full Nevada jurisdiction coverage, generated community-page expectations, and source-backed success criteria.

Community emergency-alert coverage and its safety rules are documented in [docs/community-emergency-alerts.md](docs/community-emergency-alerts.md). The current release uses live official NWS alerts and recent OpenFEMA declarations on applicable Nevada community pages; browser push is a later opt-in phase.

The moderated Challenge My View contribution workflow is documented in [docs/perspective-contributions.md](docs/perspective-contributions.md). Verified and trusted citizens can propose balanced, sourced perspectives, but only admin-approved submissions become public explorer topics.

## Tech stack

- Next.js App Router
- React
- Tailwind CSS
- Cookie-backed seeded demo state

## Requirements

- Node 24 recommended, matching the configured deployment and DataOps worker
- npm
- [Git LFS](https://git-lfs.com/) for the large civic source JSON files

## Install

```bash
git lfs install
git lfs pull
npm install
```

On macOS, install Git LFS with `brew install git-lfs` if `git lfs version` is unavailable. Run the commands above inside the cloned repository. GitHub Desktop uses the repository's LFS tracking automatically; commit and push normally after setup. See [generated artifact policy](docs/generated-artifacts.md) for adding future large files.

## Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Build locally

```bash
npm run build
npm run start
```

## Browser-assisted meeting source bootstrap

For meeting discovery regression checks, run `npm run events:categories:test` and `npm run events:lifecycle:test`. With the application running locally and the repository's meeting data available, `npm run events:browser-smoke` checks public entry, mobile navigation, community/category persistence, and the official-calendar participation path in Chromium. It defaults to `http://localhost:3000`; override with `CIVIC_SMOKE_BASE_URL` if needed. Screenshots go to the ignored `.local/meeting-first-review/` directory. These checks do not validate current government notices or real-device installation.

For blocked public meeting providers such as Reno PrimeGov or Nevada Legislature pages, use the manual official-source cache workflow:

```bash
npm run meetings:bootstrap:sources
npm run meetings:import:manual
npm run meetings:report
```

Instructions are in [docs/public-meeting-browser-bootstrap.md](docs/public-meeting-browser-bootstrap.md). This workflow is only for manually saved official public records; do not bypass authentication, CAPTCHAs, hidden endpoints, or security controls.

## Meeting source completeness and DataOps

Sprint 2C added a cache-first source recovery and accountability-readiness layer. Sprint 2E adds the retrieval worker, document cache index, source monitoring, freshness audit, RSS registry, and reprocessing run ledger:

```bash
npm run meetings:documents:discover
npm run meetings:documents:retrieve
npm run meetings:documents:verify-cache
npm run meetings:documents:extract
npm run meetings:retrieval-queue
npm run meetings:documents:ocr
npm run meetings:source-completeness
npm run meetings:documents:audit
npm run rss:registry
npm run dataops:registry
npm run dataops:monitor
npm run dataops:retrieve
npm run dataops:extract
npm run dataops:ocr
npm run dataops:reprocess
npm run dataops:audit
npm run dataops:daily
npm run sources:refresh:daily
npm run site:launch-audit
npm run dataops:dev
npm run dataops:offline
npm run admin:operations:audit
npm run ingestion:registry
npm run ingestion:audit
npm run playwright:public
npm run imports:validate
npm run trust:foundation-audit
```

Generated artifacts include `data/generated/public-meeting-source-documents.json`, `data/generated/public-meeting-document-cache-index.json`, `data/generated/public-meeting-document-text.json`, `data/generated/public-meeting-retrieval-queue.json`, `data/generated/public-meeting-source-health.json`, `data/generated/dataops-source-registry.json`, `data/generated/dataops-monitoring-status.json`, `data/generated/dataops-retrieval-run.json`, `data/generated/dataops-change-log.json`, `data/generated/dataops-reprocessing-runs.json`, `data/generated/rss-source-registry.json`, `data/generated/public-meeting-source-completeness.json`, `data/generated/public-meeting-accountability-readiness.json`, and `data/generated/public-meeting-document-audit.json`.

`sources:refresh:daily` is the broader civic refresh. `.github/workflows/civic-data-production.yml` provides daily meeting collection and broader civic refresh, persistent private checkpoints, a frozen public-data handoff to a separate publication job, and live release verification. `.github/workflows/application-build.yml` runs application regressions, typechecking and builds independently on code changes; scheduled collection does not build the app. The older DataOps workflow remains a manual recovery runner. See [launch operations](docs/launch-operations.md) for configuration, rollout and recovery; local collection alone does not publish the site.

The meeting workflow checks official calendars, retains historical records, retrieves late or revised minutes, and rebuilds local issue/event data. Its monitor stage runs `npm run meetings:upcoming-audit:strict`; unresolved coverage remains a failed audit while later document-recovery stages continue. If a public calendar looks wrong, run:

```bash
npm run meetings:refresh -- --limit=100
```

Inspect `data/generated/upcoming-meeting-coverage-audit.json` after each run. Providers marked `strictBlocking: true` need immediate source or adapter review before the app treats coverage as complete.

`site:launch-audit` is the public integrity gate. It fails on civic fixture imports, retired government links, and legacy issue surfaces that no longer route to the source-backed issue system. It also reports unresolved meeting-provider, official-roster, campaign-finance, source-document, pipeline-completeness, and freshness barriers in `data/generated/public-site-integrity-audit.json`. A command exit code of zero means there are no critical code-integrity regressions; use the artifact's `launchReady` field for the full data-readiness decision.

Remote public URLs are preserved as discovered sources. A document is marked downloaded only when a real local cache file exists. In network-restricted environments, retrieval attempts are recorded as `blocked_by_network` instead of pretending that source evidence was recovered.

For a network-enabled local or hosted run:

```bash
npm run dataops:pipeline -- --limit=100
```

For a Codex/sandbox run without public DNS access:

```bash
npm run dataops:offline
```

Trust and claims architecture is documented in [docs/trust-foundation.md](docs/trust-foundation.md). Verified Resident and Verified Voter are segmentation concepts with equal participation rights; Direct Democracy does not use hidden vote weighting.

Data Operations architecture is documented in [docs/data-operations.md](docs/data-operations.md).

Event pages lead with up to three topics, each with a category, a short explanation and a link to the original wording. Selected agenda and minutes passages have AI-assisted summaries tied to the exact excerpt. Unmatched text uses the local rules. Opening a page never runs a model. A page number appears only when the PDF page can be established. Run `npm run meetings:briefs:audit -- --runtime` to measure coverage in the public snapshot, including specific missing briefs over the next 14 days. See [how to replay and check meeting briefs](docs/meeting-operations.md#document-replay-and-resident-briefs) for an offline check.

Meeting coverage, committee and school/PTA discovery, archive retention, missing-minutes follow-up, and the public launch gate are documented in [docs/meeting-operations.md](docs/meeting-operations.md). Use `npm run meetings:refresh -- --limit=100` for the meeting workflow independently of financial/case collection; inspect `/admin/meeting-health` for gaps.

Generated artifact commit boundaries are documented in [docs/generated-artifacts.md](docs/generated-artifacts.md).

The secured platform operations console lives at `/admin/operations`. It is part of public platform admin, not GovCRM. It uses allowlisted operation IDs, admin permissions, sanitized local logs, ingestion capability coverage reports, and explicit `worker_unconfigured` / `durable_storage_unconfigured` states where production infrastructure is not yet configured.

## Demo environment variables

The current demo can run without a real backend, but these values are helpful:

```bash
NEXT_PUBLIC_ENABLE_DEMO_MODE="true"
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/direct_democracy?schema=public"
GOV_CRM_ENABLED="false"
ADMIN_PREVIEW_ENABLED="false"
```

Notes:
- `NEXT_PUBLIC_ENABLE_DEMO_MODE="true"` keeps seeded demo identity and role switching visible for QA. It must not enable synthetic civic facts, officeholders, campaign finance, posts, polls, petitions, debates, events, ads, or school statistics on public pages.
- `GOV_CRM_ENABLED="false"` keeps the government workflow scaffold hidden and gated unless explicitly enabled.
- `ADMIN_PREVIEW_ENABLED="false"` keeps private preview tools disabled in production by default.
- Without Prisma-backed or generated source data, civic surfaces show explicit empty states. User-created prototype actions remain cookie-backed.

## Civic data delivery

[Launch operations](docs/launch-operations.md) describes the persistent cloud worker, release checks, source limitations, account recovery and service verification. `/admin/launch-health` displays the deployment’s data release and outstanding source findings.

## Deploy to Vercel

1. Push this repo to GitHub.
2. Import the repo into Vercel.
3. Keep the default Next.js framework preset.
   Enable **Settings → Git → Git Large File Storage (LFS)** so Git deployments download the full civic source files.
4. Use:
   - Build command: `npm run build`
   - Install command: `npm install`
5. In Vercel environment variables, set:
   - `NEXT_PUBLIC_ENABLE_DEMO_MODE=true`
   - `DATABASE_URL=...` if your deployment path expects Prisma access
6. Deploy.

## iPhone / PWA demo usage

The app includes:
- web manifest
- Apple touch icon
- standalone display mode
- safe-area-aware mobile shell

For testers on iPhone Safari:
1. Open the deployed URL.
2. Tap Share.
3. Tap `Add to Home Screen`.
4. Launch it from the home screen for the app-like experience.

## Demo behavior

- Seeded users and role switching are intended for demos; public civic records remain source-backed or explicitly unavailable.
- State is mostly cookie-backed, so testers can interact without creating real accounts.
- Uploaded profile photo and banner references are stored in `UserProfileContent`; image bytes use Vercel Blob whenever Blob credentials are configured, with local storage only as the development fallback.
- The main navigation, vote flow, explore pages, profiles, debates, and petitions are all meant to be browsed as a prototype.

## Troubleshooting

If Next.js gets into a stale local build state:

```bash
rm -rf .next node_modules/.cache
npm run dev
```

If the dev server shows missing chunk or manifest errors, clear `.next` and restart before assuming the source code is broken.

## Video debates and public records

At `/debates`, each round compares two arguments about one question. Visitors can watch or read both and pick the stronger response locally. A signed-in audience member has one changeable pick and one editable comment per round. Speakers cannot score their own exchange. These scores have no effect on civic votes. Example rounds use original illustrations, synthetic narration and scripted fictional speakers. The existing written debates remain available.

Verified Trusted Citizens can open a topic, fill the opposing seat and record rebuttals. Open replies lock the two speakers to their original sides. Each clip needs a transcript. The browser can record for up to 30 seconds. MP4 and WebM uploads are capped at 4 MB. Publishing a clip makes the video, transcript, display label and optional source public. The video itself can identify an anonymous contributor.

Real deployments use durable sessions and the existing private Vercel Blob store. The app serves uploaded clips through the media route. The pilot keeps one version-checked board per environment, limited to 100 community rounds. It fails closed on storage errors. Demo profile switching can exercise the full flow in a local checkout with demo mode turned on. Local changes stay in the ignored `.local/debate-video/local` folder. Hosted demo profiles cannot submit to the public board. Run `node --import tsx scripts/test-video-debates.ts` for permissions and scoring checks.

The public `/records` snapshot covers selected Carson City payments, Washoe County grants and motions, and campaign reports through September 2026. Dates and coverage differ by collection. The December 14 snapshot is independent of the daily civic release. Its allowlist exporter, `scripts/export-nevada-records.py`, reads reviewed local source files and checks the snapshot totals. Research leads, AI drafts, personal contact fields and unsent correspondence stay out of the snapshot.

## Officeholder records

The five Carson City Board of Supervisors profiles have a dated roster check and selected named votes. The initial set covers 111 motions in 21 published meetings from January 6 through November 5, 2026. See the [city roster](https://www.carsoncity.gov/government/departments-a-f/clerk-recorder/elections-department/carson-city-elected-officials) and [city minutes](https://carsoncity.granicus.com/ViewPublisher.php?view_id=2). Other directory profiles retain their own verification dates.

To extend the record, check the roster for the meeting date and review the motion, item number and decision in the minutes. Add a plain-language title, source URL, PDF hash, page, result block ordinal and the seven recorded fields to `lib/officials/carson-roll-calls.json`. The ordinal starts at one and counts all complete result blocks, including skipped motions. Run `node --import tsx scripts/verify-carson-roll-calls.ts` and repeat with `--archive` in the evidence workspace to check each PDF, text hash, date and named result. Keep different rosters separate. The daily feed does not automatically add votes or promote extracted names into the official record.

Directory profiles match financial coverage by a unique official name, office, jurisdiction and seat. Published period totals retain their sources and retrieval status. Missing figures stay unknown. Directory source confidence is separate from follow-through on promises.

### Public research for AI assistants

See [Research with AI](https://www.directyourdemocracy.com/ai) for a working example. The home page advertises the public catalog. The rest of the beta keeps its default crawler restrictions. The allowlist in `lib/ai/site.ts` is shared by the robots file and response headers.

- `/llms.txt` explains the site. `/.well-known/ai-catalog.json` and `/.well-known/ard.json` serve the same Agentic Resource Discovery entries. `/mcp/server-card` describes the connection.
- Connect a Streamable HTTP MCP client to `https://www.directyourdemocracy.com/mcp` with no credentials. Use `get_site_guide` for coverage, `search_records` and `get_record` for timelines, `search_agendas` and `search_official_votes` for meetings, and `search_campaigns` and `compare_candidates` for disclosures. The HTTP equivalents are documented at `/openapi.json`. Send only public search terms.
- The plugin at `/ai/direct-democracy.zip` and the standalone skill at `/.well-known/agent-skills/direct-democracy/SKILL.md` come from `plugins/direct-democracy`. The build generates the skill digest and packages only explicitly named files. A download is independent of any third-party directory listing.
- The guide discovers coverage from each release. The same jurisdiction registry and reviewed checkbook data power Accountability and the timeline tools. Dates, partial matches, gaps and conflicting sources travel with the evidence. Inspect the timeline link when `truncated` is true. Never infer clearance, ownership, personal votes or influence from proximity alone.
- Use `/api/ai/agendas` to locate a meeting, then search `/api/ai/official-votes` by meeting ID or official. Only approved choices linked to a named official qualify. Missing names, partial roll calls and aggregate results cannot establish how an individual voted. Consult the linked agenda or minutes.
- Search `/api/ai/campaigns` for a name, office or selected donor. Pass two to four distinct report IDs as comma-separated `ids` to `/api/ai/compare`. Compare only the returned metrics and preserve the date and source limitations. Donor coverage is partial. A financial profile alone cannot establish candidacy.
- A refresh of the published meeting, official and campaign inputs updates these indexes and coverage without adding individual jurisdictions to the API. Register each meeting publisher and its hosts in the reviewed source registry. Review new document formats and providers in `lib/ai/meeting-index.ts` and `lib/ai/campaign-sources.ts`. Do not widen host or query rules to handle an unreviewed source.
- Run `npm run ai:test` to check the skill, catalog, plugin, schemas, endpoint behavior, public citations and SDK client. The existing financial runtime regression step runs these checks in CI. Run `node --import tsx scripts/smoke-ai.ts http://127.0.0.1:3000` against a running build to check the served plugin and compare MCP and HTTP answers. Review new citation hosts or query parameters in `lib/ai/records.ts` before extending source coverage. No private records, arbitrary file lookups, network fetches, messages or account changes belong in these tools.

### Public discussions and the path to service

- Everyone can read public threads in `/discussions`. A signed-in member with a confirmed email and linked profile can comment in the community square, reply, start a text debate, or join and create groups at `/groups`. Legacy feed and news comments remain local to the browser.
- Group listings are public. Self-identification and organizer approval are separate choices. Neither establishes official representation. For a restricted debate, members of either selected group can read and participate. Recheck membership on reads and mutations. Open groups admit any eligible member. Flagged content may be reviewed by moderators. Public names follow the profile’s current privacy setting.
- Use `/voices/review` to offer a public contribution for review. Private examples remain in the identity database. Publishing a video debate or a statement of intent requires current voter verification and a trusted role or an approved grant. Reviewers must have permission and recent MFA. Statements on `/voices/announcements` do not register candidates or confer an official role.
- Hosted discussions, private candidate drafts and announcements use the private Vercel Blob store with environment-specific keys, fresh reads and conditional writes. Each community board has an 8 MB limit. Plan partitioning before a board approaches that limit. Local test storage is under ignored `.local/participation/`. Hosted reads and writes fail closed when storage is unavailable.
- Run `npm run participation:test` for offline permission, moderation, rate limit, draft isolation, local comment and review checks. The session test suite includes these checks.

### Civic résumés, following and statement checks

- A public resident's shareable résumé is their existing `/citizens/<linked User.id>` page. Choose public visibility in Profile and opt into a community separately on `/voices`. The path to public service shows activity and current trusted access. Follower totals do not grant permissions.
- The résumé and `/voices?view=following` read original contributions on each request. Public text debates, named replies and town square statements, timestamped named video arguments, active public candidacy statements, published posts and personal petitions contribute. Following crosses community boundaries. The public directory uses the selected community. Private preferences, ballots, group membership, group-only conversations, review samples and browser previews remain outside this record. A public comment written with a hidden byline stays unattributed when its author goes public later.
- A confirmed account can assess a statement at `/statements` with one source and an explanation. Choices cover support, contradiction, mixed evidence and insufficient evidence. Members can revise or withdraw their own assessment. The public distribution omits hidden and withdrawn entries. Moderator controls appear on the statement itself. A claim's author and known profile owners cannot rate it. Changed wording or a changed source creates a different assessment history. Members' ratings carry no voting or role privileges.
- Use `npm run statements:review` to compare the public projection with reviewed inputs. Update the reviewed manifests and explicit source rules for new providers or jurisdictions. Run `npm run statements:review -- --write` and inspect the diff before releasing changes. Keep any unreviewed material out of the projection. Use `npm run civic:test` for isolated follow, public source, statement identity, privacy and rating checks. These run in the session suite.
- Follow relations live in PostgreSQL. Evidence is stored in a separate private, version-checked collection per statement. The cross-community reader lists existing forum files and loads up to five at once. Monitor read volume as new boards open. Failures in individual sources show a partial activity notice.

### Credibility history

Open `/credibility` from Accountability → Promises. The person filter accepts reviewed directory IDs. Share a comparison with `/credibility?claim=roads`. Public residents have a separate history at `/citizens/<profileId>?work=statements#work`. Only current, attributed contributions qualify. Each announcement commitment has its own evidence thread bound to the exact revision. Authors can add, update or withdraw one dated correction with a public citation. The original wording remains visible. Readers see the latest visible correction and active ratings, including disagreement when people supply both supporting and contradicting evidence. Removing a source or making the profile private removes the corresponding history. Official and candidate summaries are editorial and cannot be edited by a profile claimant.

- The existing civic publication job supplies the dated meeting release. The public history rebuilds its in-memory index when the published files change and reads current evidence on each request. Use `npm run credibility:test` for offline source replacement, attribution, date and matching checks, and `npm run civic:test` for correction and membership regressions.
- To add a governing body, register its reviewed office identities and aliases in `lib/credibility/records.ts` and its approved meeting provider and body in the public meeting projection. Verify the source, term, board, named choice and meeting link. Never expand a total into individual votes. A motion can be shown without a vote. Preserve coverage gaps and hold conflicting sources.
- In `lib/credibility/commitments.ts`, cite a dated campaign source, distinguish priorities from specific promises, and limit the evidence window to verified service. Campaign positions from another office do not transfer. A local promise can additionally reference a member's exact public announcement commitment digest in `memberStatementId` after checking their identity, election, seat and term against independent sources. An edit changes the digest. Do not store account identifiers, private drafts or withdrawn member text in the manifest.
- Narrow topic patterns add matching records as context only. Inspect the source motion and vote before explicitly reviewing its direction. Generate a pin with `recordDigest(official, row)` from the reviewed row. Never auto-replace pins. A changed document, role, wording, item or vote puts that comparison on hold. Legislative, executive and outcome evidence outside the meeting feed requires a separate dated source and review. A documented step can coexist with a failed proposal. No assessment or rating gives a person a trust score or changes their privileges.

### Groups and member alerts

Visit `/groups` to find or create a local group. Directory pages for published organizations link to independent, self-identified groups. Joining one does not establish official membership or give access to a listed organization’s account. Names, descriptions and counts are public. Current and future members can see the group's board and discussions. Organizers can require approval and save a private draft for review before publishing it on the board.

Members can use **My groups** to switch communities and **Notifications** to see group activity. All seven categories start enabled. Existing saved category choices are respected. Choose categories or mute a group under **My alerts**. Read receipts follow the account. Combined discussions and automatic matches appear once per community in the inbox. The signed-in bell checks an uncached count on navigation, on opening, on returning to the tab and every two minutes while visible. This feature uses on-site alerts only.

Organizers can link current local records to updates and track up to five words or phrases. Each request checks the current public catalog (up to 24 records per category). Matches include up to ten upcoming meetings within 30 days and ten records from the past 30 days. Availability depends on local coverage. Votes retain their existing eligibility rules. Eligible public petition titles are references. Group news links require reviewed coverage that names the official or candidate in the headline. A removed or changed citation no longer links from an update. Private boards are stored per environment through the existing participation store. No separate worker or per-jurisdiction notification job is required.

#### Collective action campaigns

In a group, the organizer can choose **Start a campaign**, define the requested change and supporter target, add a deadline, meeting or group petition, then review a private preview. The preview is local to the page. Launching makes the campaign visible to current and future members. Copy the group invitation for prospective members or the member link for people who have joined. A group can have 12 active campaigns and 60 total. The goal, target, deadline and petition wording are fixed at launch.

Support, informal group petition signatures and meeting RSVPs are independent choices for confirmed member accounts. Each counts once per account. Members see aggregate counts and their own choices. No participant list is published. Withdrawing remains possible after closing, and leaving a group removes the member’s choices. Counts reflect current memberships. No signature is filed with a public body, no vote is cast and an RSVP does not register someone with the host.

The campaign timeline reads the latest local calendar and released roll calls. Exact meeting identifiers and reconciled aliases determine which named votes appear automatically. A changed meeting date requires a new RSVP. An organizer can assess progress against an in-scope decision dated on or after the launch day, including after closing. The assessment is hidden when the linked decision cannot be verified. Day-level dates do not establish the order of events within a day or prove influence. New campaigns, organizer changes, changed dates and linked roll calls appear under **Campaigns** in group alerts. Member commitments do not generate alerts.

Run `npm run groups:test` to check access, read state, moderation, topic matching, affiliation routes, campaign commitments, calendar changes, outcome attribution and public source filtering. The application workflow includes these tests through `npm run auth:sessions:test`.

### Signed-in checks

The account menu links to Profile, saved items, watchlist, voting history, activity, messages, notifications and verification. A member's session uses the account ID. Public citizen links and vote responses use the linked User ID. Profile visibility changes require a confirmed database write. Email, MFA and verification gates remain separate.

Run `npm run auth:sessions:test`, `node --import tsx scripts/test-profile-mutation-session.ts` and `node --import tsx scripts/test-durable-profile-content.ts` for isolated regressions. To check the UI against a running loopback server, set `CIVIC_SMOKE_BASE_URL`, `CIVIC_SMOKE_EMAIL` and `CIVIC_SMOKE_PASSWORD` in the local environment for a disposable, email-confirmed citizen fixture with a linked profile, a .invalid email and no MFA prompt. Run `node scripts/smoke-member-navigation.cjs`. It signs in through the account menu, checks account links, theme persistence and profile visibility, then signs out. The browser blocks requests outside the local origin.

### Civic homepage and Accountability

Civic daylight is the default. The account menu switches light and dark mode for visitors and members and remembers the choice in this browser. Use `PageIntro`, `SectionHeading`, `FilterTabs` and `DirectoryTile` for new pages and directories. Reuse the `--dd-*` colors and panel, button and input classes in `app/globals.css`. Navy feature cards use `dd-inverse` to keep nested content legible in either theme.

The public homepage opens on Carson City. Signed-in members start in their saved local community. The location picker changes the URL for browsing without changing the member's voting jurisdiction. Visitors get up to three reviewed, sourced questions with no response data. Members keep their existing daily queue and verification requirements. Debate choices are separate from civic votes.

The brief reads the deployed meeting calendar, reviewed source references and the same financial runtime as `/records`. `/accountability` opens spending. The Records tab and `?section=` links retain the full collection. Explore has all eleven category filters and a searchable directory. Coverage dates and unresolved payment matches stay visible. Do not treat an unmatched payment as savings or an association as a finding of misconduct.

The checkbook refresh calculates July–June net expenses by posting date after source validation. Carson City uses paid City expenses by function. Washoe uses posted expenses by department and separately totals entries with missing clearance fields. These figures cover the checkbooks only. Use the dated `data/seed/checkbook-spending.json` fallback for older releases, held sources or invalid rollups. Reproduce each fallback from the corresponding ledger SHA-256 with `scripts/records/checkbook_totals.py` and the recorded latest date.

`/accountability?view=campaigns` compares exact names on unique Transparency USA contributor lists in the latest available cycle. Shares use only the amounts listed. PAC, union and association labels come from the published names. Keep the reviewed Nevada LLC receipts separate from directory totals. Test with `node --import tsx scripts/test-campaign-funding.ts` and `python3 -B scripts/records/test_refresh.py`.

#### Money timeline

Open `/accountability?view=timeline&communityId=carson-city` or use `communityId=washoe-county`. The `case`, `kind` and `q` parameters select a reviewed case, filter events or search a jurisdiction. Exact dates sort chronologically. Cycle totals without a receipt date sit outside that sequence. Only the named parties, actions and officials supported by the linked sources should appear. Separate group votes, approvals, invoices, postings, clearing records and unconfirmed contract matches.

The existing Civic Data Production job checks both ledgers through `scripts/records/refresh.py`. Verified contract and account matches extend reviewed cases. Discovery uses the downloaded ledger, public filing rows, scoped contributor lists and meeting evidence. New candidates are held for review in the worker checkpoint at `data/generated/nevada-financial-timeline-review-queue.json`. The public release and site bundle exclude this file. Held sources preserve the previous review report with a held status. The public timeline uses the reviewed baseline if there is no verified update. The publication job verifies the digest of every jurisdiction's complete timeline against the live site.

To add a jurisdiction, add a unique ID, public name, community and county IDs, exact jurisdiction labels, filing scope and board IDs in `data/seed/timeline-jurisdictions.json`. For a compatible public Socrata checkbook, set `ledgerUrl` and `ledgerFormat` to the matching adapter (`carson` or `washoe`). Confirm the ledger columns, amount signs, business and office rules with fixtures before enabling another source. New formats require a reviewed adapter. The next full collection runs discovery for the registered area. Check each lead against the original sources before adding public `cases` using the `TimelineCase` format. An area that needs automatic payment extensions also needs contract or account validation in the refresh and a builder in `lib/financials/timelines.ts`. Keep name-only matches out of automatic publication.

Run `python3 -B scripts/records/test_refresh.py` and `node --import tsx scripts/test-nevada-records.ts`. For an offline replay, place the CSVs at `.local/ledgers/<id>.csv` and run `python3 -B scripts/records/refresh.py --replay .local/ledgers --output .local/ledger-replay.json --report .local/ledger-status.json --timeline-queue .local/timeline-review.json`. The replay never updates live data. Inspect each scan status before interpreting an empty result.

The Voices directory requires a public profile and a separate, removable public community selection. The existing UserTag and Follow tables store the selection and account follows. Public resident work is ordered by recency and name, without paid placement. Browser-only drafts, personal votes and follower identities are excluded.

Run `node --import tsx scripts/test-local-voices.ts`, `node --import tsx scripts/test-nevada-records.ts`, and `npm run events:browser-smoke` with a running application. Verify all collections and the public release ID after deployment.
