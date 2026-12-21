# Adding a calendar to Meeting Watch

A calendar describes a public body in its local time zone. The process separates dated evidence, current confirmation and an actionable agenda. It runs in the cloud. People following an issue never have to confirm dates.

## Find official sources

1. Start with the governing body's official website. Record the board, jurisdiction, state, IANA time zone and links to its calendar, meeting vendor, public notices, school district or clerk. Use published calendar exports and department feeds where available. Record an authority's own meeting list separately from a statewide index. A vendor’s RSS and iCalendar views can corroborate its data format but are still one publisher.
2. Identify the local calendar ID and restrict the parser to that board. Legistar department IDs differ from the JSON API body IDs. Use the department link from the official calendar or Departments page. The annual RSS URL on DepartmentDetail.aspx has M=DDC, ID, GUID and Mode set to its year. The time zone is supplied by the jurisdiction, never inferred from a time without an offset.
3. For notices on a state portal, use the published entity and public body selectors. For example, Nevada's [public notice system](https://notice.nv.gov/) exposes SelectEntities, SelectBodies and [SelectNotices for one authority](https://notice.nv.gov/API/SelectNotices?id=1163). Match the assigned ID, notice type, title, start time and status. Each state needs its own source rules. Do not use a statewide homepage or a recurring weekday as proof that a meeting was scheduled.

## Run a read-only trial

For a new Legistar board, add a record to [the trial manifest](../data/seed/meeting-watch-trials.json). Give it a unique ID. Copy the government name and board title as they appear in the meeting page title. Use the calendar's canonical HTTPS tenant URL. This is enough to run the collector without creating a page, publishing data or adding a per-city workflow.

```sh
env -u BLOB_READ_WRITE_TOKEN node --import tsx scripts/meeting_watch/trial.ts madison-wi
env -u BLOB_READ_WRITE_TOKEN node --import tsx scripts/meeting_watch/trial.ts
```

The read-only job also runs on relevant pushes to main and manual Local meeting watch runs. It has no storage credentials and runs independently of production refreshes. The hourly schedule only checks live jurisdictions.

The collector searches both years when the window crosses January. It checks the board feed, the event detail ID, GUID, jurisdiction, body and day, and the single iCalendar occurrence. It compares times when a detail time is available. It never follows URLs supplied by an unreviewed listing. It checks up to 24 events per trial board, prioritizing upcoming dates. An overflow, malformed page, disputed time or unavailable source produces an incomplete result. An explicit empty feed is different from an unavailable feed. A trial with no upcoming listings stays pending, even if all requests succeed.

Verify the logs against original links and compare the local and cloud results. A successful trial verifies calendar discovery for that board only. Review the agenda source, comment deadlines, cancellations, coverage and possible missing bodies separately.

## Register a live source

- Register the community in `lib/meeting-watch/registry.ts`. Include state and time zone, scope each meeting and source URL, and describe the source checks for display. Register collectors in `plans.ts`. A trial's `collectBoard(...).observation` implements the common calendar contract. Add an independent public notice or agenda source where available. Keep trial-only boards out of the production registry.
- A new adapter returns an Observation containing only checked, normalized meetings, sources successfully read and a partial flag. Use HTTPS, fixed destinations, size and time limits. Treat missing listings as unknown. Respect access denials and do not store cookies or use personal sessions. Keep public retrieval separate from the job that can update storage.
- Reconcile exact IDs or unambiguous board, day and time matches. Preserve separate same-day meetings and keep agendas with their publisher. Quarantine conflicting starts. Honor explicit cancellations. A prior schedule cannot trigger a new alert. A source that only publishes a date must never establish a vote, final terms, attendance or payment.
- Add fixtures for scope, outages, empty calendars, invalid and duplicated identifiers, cancellations, local time, year boundaries and revisions. Run the [local checks](issue-tracker.md#check-the-live-sources-locally). Review time-zone handling in related archive, issue and group functions before enabling participation outside Nevada. A new vendor needs a parser and tests.
- Verify the first production readback, the source breakdown and the public route. Monitor the workflow and the age displayed on the site. A green publication can include partial coverage. If a source becomes inaccessible, keep checking independent publishers. Future runs can restore coverage automatically.

## Current limits

The hourly collector runs at most three jurisdictions concurrently. The job has a 15-minute deadline. For additional states, group boards into bounded batches by provider and jurisdiction before raising workloads. Limit per-host concurrency. Add state and vendor adapters as needed. The existing registry serves Carson City and Washoe County. Madison, New York City and Denver are read-only interoperability tests.

The current private snapshot uses the v2 path. Its first update imports validated history from v1 when present. Older builds continue to read v1 during deployment. A missing v2 file allows reading the older snapshot at its original timestamp. An invalid file does not silently roll back a cancellation.
