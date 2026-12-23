# Measuring repeat visits

Open **Admin → Operations → Audience and return visits** at `/admin/audience`. A current, verified admin or platform admin session with recent MFA and data operations access is required. Demo sessions, previews and delegated accounts cannot view the report. Only aggregates are rendered. A storage error is reported as unavailable. An empty store is shown as waiting for the first qualifying visit.

## Reporting rules

- The unit is a verified-email account or a signed-out browser. Report the two groups separately. One participant can use several browsers, sign in after visiting, or share a device. Accounts do not demonstrate residency, voter status or unique people.
- Participation is optional. A browser must choose to allow counts, then interact with a selected civic page. A load or prefetch alone never counts. Active and returning figures cover today, the last seven days and the last 30 days including today, in Pacific time. The chart covers up to 14 dates.
- Two or more active dates within the same reporting window make a return. Return rate is that count divided by the active count in the same group and period. This is a within-period share, not a cohort retention rate. Clicking a marked meeting link qualifies as activity and counts once per account or browser per period. The destination opening successfully or being read cannot be verified.
- The first measured day can be partial, as can today. There is no backfill. Date each snapshot. For grant reporting use verified accounts first, and report partner tallies of distinct pilot participants separately. No geographic or partner attribution is collected. Do not infer partner or county totals from sitewide traffic.
- Do Not Track, Global Privacy Control, known robots, browser automation, prefetch, demos, preview, staff and unverified sign-ins are excluded where detectable. Client signals and browser identifiers can be spoofed. Signed-out staff cannot be identified. Decline on testing devices. Filtering, outages, inactive readers and consent choices can all reduce coverage.

## Storage and controls

The account menu links to `/privacy`. Opt-in lasts up to 30 days in local storage. A session-specific tag binds member consent to a single sign-in. Guest choices never authorize member tracking. A different sign-in requires its own permission. Declining or withdrawing sets the browser preference to off. Prior counts stay in the rolling window. On a public computer use a fresh browser profile or clear site data between users.

Only a 36-character consent tag or random browser code and a fixed action go to the same-origin endpoint. Session cookies authenticate members. No page address is sent as a referrer beyond the origin. No interests, votes, email addresses, raw account IDs, IPs, referral details or destinations are stored by the measurement system. Normal hosting and security logs are separate. Treat the private coded ledger as sensitive. Never publish it, export individual activity, or include it in a civic release.

Production uses the existing private participation Blob store, conditional writes and bounded retries. Local development uses the ignored local participation directory. Only current-window dates are read into totals. Expired rows are pruned on the next qualifying write. Monitor POST failure rates, storage size and latency. Collection is best-effort and cannot interrupt civic actions. This small pilot reads one object per request and rewrites it on changes. Move to transactional daily rows and add abuse controls well before heavy concurrent traffic or the 8 MB collection limit.

## Checks

Run `node --import tsx scripts/test-audience.ts`, `npm run typecheck` and `npm run build`. Use an isolated local browser for positive tests. Check refusal, first interaction, repeated same-day interactions, a source click and withdrawal. In production verify the public controls, anonymous admin redirect, blocked cross-site requests and the protected report after the first genuine visit. Never seed live analytics with test traffic.
