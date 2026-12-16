# Small meetings product and grassroots launch plan

Carson City is the reference community for the pilot as of December 13, 2026. Test the [interpretation workflow](carson-interpretation.md) first on Board of Supervisors records. Include planning and zoning and the school district in the next review. The original October 10 plan proposes four to six weeks after operating owners are confirmed. Dates below are relative weeks.

Direct Democracy should help a resident answer: **What is being decided near me, which meeting can I access, how do I take part, and what happened afterward?** Small committees, planning and zoning hearings, and school boards make that promise concrete. Vote remains a flagship civic signal connected to the underlying issue and source record. It is not an official ballot or a substitute for a government's public comment process.

The finish line for this release is a dependable local pilot with repeat use. Statewide completeness, a native app, and additional social features are outside that finish line. [Launch operations](launch-operations.md) remains the technical source of truth for collection, publication, deployment, account services, and recovery. This plan adds product acceptance and resident adoption gates; it does not supersede those controls.

## What exists and what still needs work

The repository has source-backed meeting records, agendas and minutes, event details, source links, community views, source health screens, saved-item and in-app update foundations, and PWA metadata/icons. Its documented production path collects meetings once daily and verifies the release that reaches the public application. A successful build alone cannot establish current coverage or a successful deployment.

The first implementation slice accompanying this plan is a public home focused on meetings, a visible Meetings navigation entry, meeting category filters, and general participation guidance. That slice improves discovery. It does not establish complete coverage, verified comment deadlines, delivered reminders, durable feedback, or a tested installation experience. Confirm its final behavior through the application changes and browser checks.

| Evidence in the repository | Launch implication |
| --- | --- |
| `app/events/page.tsx`, `app/events/[eventId]/page.tsx`, `lib/events/types.ts` already expose meetings and their source material. | Refine the existing path; avoid a second calendar with conflicting records. |
| `lib/public-meetings/carson-calendar.ts` recognizes many small bodies, and `data/seed/public-meeting-sources.json` includes city, school board, and school participation sources. | Recognized names and registered sources are inventory seeds, not proof that every current meeting is imported. |
| `proxy.ts` currently allows public civic browsing; private account and administrative routes remain gated. | Test shared meeting links while logged out. Do not place identity verification before public information. |
| `app/get-started/page.tsx` and `app/private-beta/page.tsx` emphasize account and verification steps early. | Make first-use testing about finding and accessing a meeting. Request an account only when the chosen action needs persistence or identity. |
| `lib/private-beta/feedback.ts` and `lib/private-beta/invites.ts` write JSON under `data/private`. | Do not rely on those filesystem writes as durable hosted feedback or invitation records. Resolve storage or provide a tested, consent-based temporary support channel before recruiting. |
| `app/manifest.ts` and `app/layout.tsx` provide installation metadata. | Verify actual iPhone and Android installation and reopening; metadata does not prove reminder delivery or offline support. |
| July `private-beta-*` reports include earlier auth-gate expectations and zero recorded invites/feedback at that snapshot. | They are historical checks, not current product readiness or evidence of no real-world users. Rerun relevant checks against the present flow. |

## The resident story that must work

“I heard something might change at my school or in my neighborhood. I can find the right public body, see its next published meeting, understand the relevant agenda item, find the host's attendance and comment instructions, save the date, and later see the source-backed result.”

Definition of done for the pilot:

1. A first-time visitor chooses a community and finds an applicable meeting or its official calendar within two minutes, without signing up or knowing the government's organizational structure.
2. The detail shows the exact body, local date and time, meeting status, official notice, available agenda, and available location or remote access. Missing information is labeled unknown. Cancelled and postponed meetings cannot look like ordinary upcoming meetings.
3. The page explains what that body handles and distinguishes attending, watching, and commenting. Exact comment deadlines, submission addresses, sign-up rules, accessibility contacts, and time limits appear only when supported by the specific official source; otherwise the page directs the resident to confirm them with the host.
4. The resident can take one useful next step: save the meeting, add its confirmed date to a calendar, open official access or comment instructions, or open the relevant agenda. An app RSVP must not imply registration with the public body. A static calendar download must explain that later changes may require updating it.
5. The resident can return to the same stable link after the meeting for published minutes or a reviewed outcome, with sources. If minutes are absent, the page says they are pending or unavailable; it does not infer a decision from the agenda.
6. On a phone, the resident can share the link, reopen it without an account, and report a wrong date, broken link, or missing body. Saving/account-dependent actions give a clear next step and preserve the intended meeting destination.

Observe ten residents attempting this story on mobile. The working acceptance target is eight completing steps 1–4 without help and explaining the next step in their own words. Treat this as a pilot hypothesis, not a universal usability benchmark.

## Coverage starts with a body inventory

Choose one pilot jurisdiction and inventory all its relevant public bodies before claiming coverage. Initially offer dependable detail for roughly 8–12 priority bodies; keep the other inventoried bodies visible as official-source links or clearly identified gaps. The exact count must follow the official inventory, not this planning estimate. Do not silently redefine the denominator to include only successful imports.

Create one inventory row per governing body and separately named subcommittee. Record jurisdiction, parent body, remit, public source URLs, source/adapter ID, human owner, last successful source check, next published occurrence, agenda/access/comment evidence, last imported occurrence, deployment verification, gap reason, and next review date. Joint sessions need explicit relationships; sharing a calendar provider does not merge the bodies.

| Carson City inventory group | Initial sources and scope | Accountable role |
| --- | --- | --- |
| Board of Supervisors and formally identified joint sessions | Existing city source and calendar adapter; retain the actual body/session identity. | Coverage steward, with engineering for parser gaps |
| Planning Commission, planning or zoning hearings, Board of Appeals, Historic Resources Commission | Names recognized by the city adapter are starting points. Verify current remit and hearing host; do not invent a separate zoning board. | Coverage steward |
| School District Board of Trustees and separately published board committees | Existing school board source; inventory committee calendars independently rather than assuming the main board feed contains them. | School source steward |
| Audit, 9-1-1 Surcharge Advisory, Utility Finance Oversight, Debt Management, and other small committees | Recognized city-calendar names seed review. Verify current existence, separate notices, and calendars before advertising coverage. | Coverage steward |
| Library, Parks and Recreation, Open Space, transportation, airport, and other listed boards | Complete the inventory from the official directory/calendar, then prioritize by upcoming meetings and resident demand. | Coverage steward |
| School-level advisory bodies and PTA/PTO meetings | Review district/school public calendars and organizer-submitted public notices. Keep parent organizations distinct from government bodies. Never infer recurrence or government minutes requirements. | School source steward and organizer contact |
| State or regional bodies with a direct pilot-area decision | Include when relevant and evidenced; label their jurisdiction and avoid claiming full statewide coverage. | Coverage steward |

The [Carson City school board page](https://www.carsoncityschools.com/our-district/school-board) is an official starting point for school governance. The [Washoe County Citizen Advisory Boards page](https://www.washoecounty.gov/CABS/) and [boards and committees directory](https://www.washoecounty.gov/your_government/board_committees/index.php) illustrate why neighborhood and committee inventories matter if Washoe becomes the pilot or a later expansion. These are reference examples, not partner endorsements or evidence that the app currently covers every listed body.

Report three separate measures weekly:

- **Body inventory status:** every in-scope body has an owner and an explicit status: current imported meetings, checked official calendar with no upcoming notice observed, source gap, or outside the initial detailed pilot. A quiet calendar is an observation, not proof that the body will not meet.
- **Upcoming occurrence completeness:** compare imported meetings with all dated official notices found for the same bodies and next 30 days, including special sessions and cancellations. Show numerator and denominator. If the source cannot be checked, the denominator is uncertain and coverage cannot be called complete.
- **Access and outcome completeness:** report how many upcoming records have confirmed time/access/agenda/comment evidence, and how many completed records have published minutes or reviewed outcomes. Count absent publications separately from failed retrievals.

For pilot bodies, manually check official calendars weekly and recheck a promoted meeting's notice within 24 hours of the briefing or outreach. Recheck within 24 hours of the meeting when practical. These are proposed operator service targets; the six-hour collector does not guarantee provider availability. No recurring dates or procedural rules may be fabricated to fill gaps.

## Ship and defer

Ship the existing meeting experience made useful: public entry, clear body/category discovery, trustworthy details, official participation links, one working save/calendar path, stable share links, an outcome return path, visible coverage limits, installation help, and a reliable correction channel. Preserve Vote, Explore, Profile, and demo switching while centering the pilot on meetings.

Defer a native App Store release, statewide completeness claims, GovCRM expansion, new social-feed features, official scorecards, payments, and new identity/voter-verification infrastructure. Browser push and automated email digests can follow after delivery, consent, opt-out, and event-change behavior work reliably. A manually prepared briefing to residents who explicitly opt in can test the return loop first; nothing in this plan authorizes sending it now.

## Prioritized release backlog

| Priority and deliverable | Existing implementation path | Acceptance and owner |
| --- | --- | --- |
| P0: Meeting discovery and understandable first visit | `app/page.tsx`, `components/ui/main-nav.tsx`, `components/ui/nav-links.tsx`, `app/events/page.tsx` | First slice: public home, Meetings navigation, category filter. Test logged-out entry, small-body discovery, and retained community/filter state. Engineering owns. |
| P0: Verified pilot inventory and gaps | `data/seed/public-meeting-sources.json`, `lib/public-meetings/carson-calendar.ts`, `lib/public-meetings/nevada-agency-sources.ts`, `scripts/audit-upcoming-meeting-coverage.ts` | All inventory rows have owners; each priority body's official notices are reconciled with the live app. Coverage steward owns, engineering fixes source failures. |
| P0: Clear meeting access | `app/events/[eventId]/page.tsx`, `lib/events/types.ts`, `lib/events/civic-events.ts` | First slice supplies general participation guidance. Follow-up structures source-specific access and comment details, provenance, and unknown states. Coverage steward verifies; engineering implements. |
| P0: Durable feedback and support | `lib/private-beta/feedback.ts`, `lib/private-beta/invites.ts`, `app/feedback/actions.ts`, `app/admin/private-beta-feedback/` | Submission persists across a deployment/restart, is visible only to authorized staff, and receives a receipt. Until that passes, use an explicitly published, tested support channel and private operator log. Engineering and launch lead own. |
| P0: Date saving and return path | `components/domain/civic-event-card.tsx`, `lib/server/favorites.ts`, `lib/citizen-actions/updates.ts`, `lib/notifications/store.ts` | Audit existing save/update behavior first. Provide one reliable save/calendar option; label static calendar limitations. Verify return to minutes/status. Do not present in-app updates as delivered reminders. Engineering owns. |
| P0: Mobile acceptance and live data | `app/manifest.ts`, `app/layout.tsx`, `app/admin/launch-health/`, `app/admin/meeting-health/`, `scripts/smoke-private-beta-live.ts` | Fresh deployment check plus iPhone/Android usability and installation tests; current test expectations match public browsing. Engineering owns. |
| P1: Short meeting-oriented onboarding and tester guide | `app/get-started/page.tsx`, `app/private-beta/page.tsx` | Community → relevant meeting → useful action, with verification reserved for actions that require it. Preserve account and demo flows. Engineering/product lead own. |
| P1: Opt-in briefing and minimal measurement | `lib/citizen-actions/updates.ts`, `lib/notifications/preferences.ts`, existing invite/feedback administration | Manually validate weekly relevance before automating delivery. Use consented cohort records and aggregate events; do not collect political positions for acquisition measurement. Launch lead owns. |

No auth, reminder-delivery, or storage implementation is supplied by this plan. The associated UI slice does not close those backlog items.

## Release gates

| Stage | Gate to enter | Evidence needed before expanding |
| --- | --- | --- |
| Observed pilot, up to 25 residents | One selected community; named owners; priority bodies checked; no known wrong date/access claim in promoted meetings; working mobile read/share path; tested correction channel. | Ten observed sessions, two weekly coverage checks, prioritized feedback, and at least one complete meeting-to-outcome cycle. A source-only fallback may be used if clearly labeled. |
| Private beta, approximately 100 cumulative residents | P0 paths pass; durable feedback or the disclosed temporary channel is operational; deployed data verified; install/reopen and saved-state behavior tested; account recovery checked if accounts are required. | Activation and return-use results, source correction response times, and at least two real meeting cycles. No unresolved critical blocker in the advertised journey. |
| Local public launch, approximately 250 cumulative residents | Pilot coverage claims match the inventory; incoming corrections and support fit staff capacity; repeat use is demonstrated; public landing/shared links are useful; critical source failures have visible fallbacks and owners. | Weekly review of cohort retention, useful actions, and coverage. Review intentional `noindex` settings separately before discoverability work; do not remove them automatically. |

Growth numbers refer to cumulative enrolled pilot residents and are working hypotheses, not deadlines or external benchmarks. Record invitations separately. If residents cannot find relevant meetings or do not return, pause cohort expansion and repair the journey. Reliable information browsing can launch without a production voter-verification service; do not advertise verified-voter capabilities beyond demonstrated support.

## Four to six weeks of work

| Week | Product and coverage work | Resident and launch work | Exit evidence |
| --- | --- | --- | --- |
| 1 | Select community; assign owners; finish inventory; inspect upcoming 30 days; validate first UI slice and mobile critical path. | List 25 prospective testers through existing relationships; prepare draft invitation and consent-based research log. | Every pilot body has a status and owner; five internal tasks succeed; one support route works. |
| 2 | Close wrong dates/links, confusing labels, missing-body discovery, and feedback persistence or temporary support path. | Invite first 25; observe ten sessions; ask what they expected to find and where they got stuck. | Eight of ten independently find a relevant meeting/access step, or a concrete fix list before expansion. |
| 3 | Finish one reliable save/calendar path and meeting outcome navigation; review published participation details. | Run first opted-in weekly briefing and follow up after the relevant meeting; approach five potential distribution partners for permission. | At least one real meeting cycle documented; first activation results; no unsupported procedural claims. |
| 4 | Repair the three highest-impact failures; verify fresh data on the public deployment and installation on phones. | Expand toward 100 through consenting partners and resident referrals if private-beta gates pass. | Two weekly cohorts measured; support load is manageable; all promoted notices rechecked. |
| 5 | Recheck all body gaps and first cohort week-four return use; harden the narrow successful journey. | Publish useful meeting-specific cards and a weekly briefing through approved channels; pilot an in-person walkthrough. | Repeat-use evidence and two meeting cycles; decide whether to open locally. |
| 6 | Public launch gate review, correction/recovery drill, and next four-week backlog based on observed need. | Expand toward 250 only if gates pass; ask participating partners for another approved distribution slot. | Document ship/hold decision, current coverage limits, operating owner, and next cohort targets. |

A four-week release is possible if the pilot gates close early; week-four retention still requires a full follow-up window and must not be claimed prematurely. Otherwise weeks five and six are repair time, not extra feature scope.

## Grassroots recruitment for 25 then 100 then 250

The pitch is practical access to local government. Lead with a specific useful meeting page, not the total number of features. Remain nonpartisan: invitations do not recommend a candidate, policy position, or how someone should vote. Recruit for task learning and community usefulness, not political sentiment.

| Cohort | Proposed activity | Hypothesis to test |
| --- | --- | --- |
| First 25 | Founder makes personal invitations; ask a mix of experienced meeting attendees and people unfamiliar with the process. Conduct ten short observed sessions. | At least 15 reach a relevant meeting plus a useful next step within seven days. Learn whether the page answers their actual question. |
| First 100 cumulative | Seek permission from roughly five local distribution partners; offer a ready-to-use meeting blurb or walkthrough. Ask existing testers to share one relevant meeting with someone who would find it useful. | At least 60 activate; obtain ten self-reported real-world access actions across the cohort; measure return use by enrollment week. |
| First 250 cumulative | Extend the successful channels to roughly ten partners, recurring newsletter placements, library/community noticeboards, and meeting-specific QR cards where permitted. | Maintain activation near 60%, with a working week-four return target of 30% of activated residents. Expansion must not outrun support or coverage. |

Potential channels include neighborhood associations, parent organizations, libraries, community centers, local newsletters, and residents already attending public meetings. Government clerks and school staff can help identify authoritative sources; they are not presumed endorsers. No named organization has agreed to partner. Get organizer permission for meeting-room materials and any distribution list use. Do not scrape personal contact lists or automate outreach.

Track partner/channel only at a coarse level, using a simple consented roster or campaign link. Avoid storing issue views, voter records, or detailed behavioral profiles in the launch log. Count distinct residents and deduplicate repeat visits; anonymous aggregates and voluntary follow-up are sufficient for early learning.

## Outreach drafts

These are drafts for the launch lead to adapt and send with appropriate permission. No outreach has been sent as part of this plan.

**Personal invitation**

> Hi [name] — I'm testing Direct Democracy with a small group in [community]. It helps people find local school board, planning, and committee meetings, open the official agenda, and understand how to attend or comment. Would you try finding one meeting that matters to you and tell me where the experience is confusing? It takes about ten minutes. Here is [meeting or community link]. This is an independent, nonpartisan pilot; coverage is still being checked, and the official notice is the authority for meeting arrangements. Feedback: [tested support link].

**Partner blurb**

> Looking for local government meetings? Direct Democracy's [community] pilot brings together public meeting notices, agenda links, and participation guidance for selected school, planning, and committee bodies. Try [link], check the listed coverage, and tell the team if something is missing or wrong at [support link]. This independent pilot does not submit official votes or public comments for you.

**Weekly briefing outline**

1. “Local meetings for [dates] in [community]” and the notice-check time.
2. Three to five relevant upcoming meetings: body, local date/time, one neutral source-backed agenda sentence, and meeting detail link.
3. Access options and any source-confirmed comment deadline, with the official notice next to the claim. State when details need confirmation.
4. “What happened”: published minutes or reviewed outcome links from earlier meetings; label pending minutes.
5. Coverage gaps, changed/cancelled meetings, correction link, and opt-out instructions for the delivery channel.

Offer installation help after someone finds value or saves a meeting. “Add to Home Screen” is the current download-like experience; do not imply an App Store listing, offline guarantees, or push reminders.

## Metrics and the weekly decision

Define an **activated resident** as a distinct pilot participant who, within seven days of first use, opens a relevant meeting and performs one useful action: opens the relevant official agenda/access/comment instructions, saves the meeting, or exports its confirmed date. Instrumentation may establish the click or save; it cannot establish that someone read a document, attended, or submitted a comment.

Define a **returning active resident** as an activated resident who returns in a later weekly window and opens another relevant meeting or the previous meeting's outcome, with a useful action. Measure the first return window on days 8–14 after first use and week four on days 22–28. Use the original activated cohort eligible for the full window as the denominator. Track official attendance/comment submission only as optional self-report, labeled accordingly.

The weekly dashboard should contain:

- Invited, first visitors, activated residents, and activation rate, by broad channel.
- Median observed time to a relevant meeting and unassisted task completion.
- Returning active residents by enrollment cohort, including users eligible for the full follow-up window.
- Official-access clicks, saves/calendar exports, outcome visits, and optional self-reported participation; keep these distinct.
- Body/occurrence coverage, unresolved source gaps, known wrong dates/access links, and age of last successful source/deployment checks.
- Correction receipt and resolution time, open blockers, and operator hours.
- Install/reopen success as a supporting measure. Downloads, RSVPs, shares, and pageviews are not proof of civic participation.

Proposed decision targets are 60% seven-day activation among enrolled residents given a full seven days to try the product, 30% week-four return among activated residents, and ten optional reports of real-world attendance, watching, commenting, or understanding an outcome in the first 100-person cohort. Also report visitor-to-activation conversion separately. These are hypotheses. Small samples need the underlying counts and resident explanations; do not present a percentage alone as product-market fit.

## Support and correction operations

Assign one launch lead to own the inbox and one coverage steward to own meeting corrections; the same person may cover both during the pilot. Engineering owns data/parser defects and persistence. Publish the actual staffed hours rather than promising round-the-clock support.

During those hours, target same-day triage for a wrong time, cancellation, access link, or comment instruction on a meeting within 48 hours; acknowledge other reports within two working days. If a critical claim cannot be checked promptly, mark it unconfirmed and route users to the official source. Preserve the old source and correction record. Verify the corrected record on the deployed site before closing the report, then inform the reporter only if they consented to follow-up.

Keep a private log of report ID, meeting/body, source, severity, owner, next action, receipt time, resolution, deployment check, and permitted contact. Publish a brief correction note where useful, without private contact details. The app's existing feedback workflow must pass persistence and authorization checks before it becomes the only channel. Invites also need durable storage before their status counts are trusted.

Every week the launch lead and coverage steward review the three most frequent resident failures, unverified sources, upcoming promoted meetings, and support time. Fix the narrow journey before adding features. A provider failure may coexist with a successful data release, and a fresh release may still have missing bodies; keep both states visible.

## Time and budget assumptions

This plan assumes one product/launch lead at 6–8 hours per week, engineering at 15–25 hours per week during the release push, and one coverage steward at 3–5 hours per week, with a backup for absence. These are planning allocations, not staffing already secured. If one person performs every role, reduce the initial detailed body list and cohort growth rather than remove source checks.

Use existing hosting and tooling. Propose an incremental outreach allowance of $100–$300 total for printing and small permitted local sessions, with no paid acquisition in this pilot. This excludes engineering labor and existing infrastructure bills; review actual hosting/storage usage separately before setting a cap. No purchase or spend is authorized by this estimate.
