import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { calendarEvidence, isUpcoming, nevadaDate, trackedBoards } from "@/lib/dataops/calendar-evidence";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const OUTPUT_PATH = path.join(GENERATED_DIR, "upcoming-meeting-coverage-audit.json");
const SEED_PATH = path.join(process.cwd(), "data", "seed", "public-meeting-sources.json");
const COVERAGE_PATH = path.join(process.cwd(), "data", "seed", "nevada-jurisdiction-coverage.json");

type MeetingSource = {
  id: string;
  name: string;
  jurisdiction: string;
  active: boolean;
  scraperType?: string | null;
  directCollectionCadenceDays?: number | null;
  coverageBodies?: Array<{ id: string; name: string; aliases?: string[] }>;
};

type PublicBody = {
  id: string;
  name: string;
  seed_source_id: string;
};

type Meeting = {
  id: string;
  public_body_id: string;
  meeting_date: string | null;
  title: string;
  source_urls: string[];
  meeting_status?: string | null;
  meeting_time_known?: boolean | null;
  governing_body?: string;
  meeting_summary?: string | null;
};

type DirectProvider = {
  source_id: string;
  provider_name: string;
  jurisdiction: string;
  meetings_discovered: number;
  meetings_parsed: number;
  failures: number;
  notes?: string | null;
  newest_meeting_found: string | null;
};

type ManualProvider = {
  provider_id: string;
  source_name: string;
  status: string;
  newest_meeting_found?: string | null;
};

type CoverageCatalog = {
  providers?: Array<{ id: string; name: string; providerGroup: string }>;
  jurisdictions?: Array<{ id: string; name: string; kind: string; providerId: string; communityIds: string[] }>;
};

function readJson<T>(filePath: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function generatedPath(fileName: string) {
  return path.join(GENERATED_DIR, fileName);
}

function parseTime(value: string | null | undefined) {
  const time = Date.parse(value ?? "");
  return Number.isFinite(time) ? time : null;
}

function numberArg(name: string, fallback: number) {
  const raw = process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`);
}

if (hasFlag("help")) {
  console.log([
    "Usage: node --import tsx scripts/audit-upcoming-meeting-coverage.ts [--strict] [--max-stale-days=N] [--body-visibility-days=N]",
    "",
    "Checks every configured meeting provider for future-dated meeting coverage.",
    "--strict exits non-zero when direct, non-manual providers are stale or failing.",
    "Configured school bodies are checked independently; the default public-visibility horizon is 120 days.",
  ].join("\n"));
  process.exit(0);
}

const generatedAt = new Date().toISOString();
const now = Date.now();
const maxStaleDays = numberArg("max-stale-days", 3);
const bodyVisibilityDays = numberArg("body-visibility-days", 120);
const strict = hasFlag("strict");
const sources = readJson<MeetingSource[]>(SEED_PATH, []).filter((source) => source.active);
const coverage = readJson<CoverageCatalog>(COVERAGE_PATH, {});
const requiredProviders = coverage.providers ?? [];
const requirementsByProvider = new Map<string, NonNullable<CoverageCatalog["jurisdictions"]>>();
for (const requirement of coverage.jurisdictions ?? []) {
  const requirements = requirementsByProvider.get(requirement.providerId) ?? [];
  requirements.push(requirement);
  requirementsByProvider.set(requirement.providerId, requirements);
}
const bodies = readJson<PublicBody[]>(generatedPath("public-meeting-bodies.json"), []);
const meetings = readJson<Meeting[]>(generatedPath("public-meetings.json"), []);
const directProviders = readJson<DirectProvider[]>(generatedPath("public-meeting-provider-report.json"), []);
const manualProviders = readJson<ManualProvider[]>(generatedPath("public-meeting-manual-provider-report.json"), []);
const directById = new Map(directProviders.map((provider) => [provider.source_id, provider]));
const manualById = new Map(manualProviders.map((provider) => [provider.provider_id, provider]));
const sourceById = new Map(sources.map((source) => [source.id, source]));
const bodyById = new Map(bodies.map((body) => [body.id, body]));
const providerIds = new Set([
  ...requiredProviders.map((provider) => provider.id),
  ...trackedBoards.map(board => board.id),
  ...sources.map((source) => source.id),
  ...directProviders.map((provider) => provider.source_id),
  ...manualProviders.map((provider) => provider.provider_id),
]);

const rows = [...providerIds].map((providerId) => {
  const source = sourceById.get(providerId);
  const direct = directById.get(providerId);
  const manual = manualById.get(providerId);
  const requiredProvider = requiredProviders.find((provider) => provider.id === providerId);
  const coverageRequirements = requirementsByProvider.get(providerId) ?? [];
  const providerMeetings = meetings
    .filter((meeting) => bodyById.get(meeting.public_body_id)?.seed_source_id === providerId)
    .filter((meeting) => parseTime(meeting.meeting_date) !== null)
    .sort((left, right) => (parseTime(left.meeting_date) ?? 0) - (parseTime(right.meeting_date) ?? 0));
  const upcomingMeetings = providerMeetings.filter((meeting) => isUpcoming(meeting, now));
  const board = trackedBoards.find(item => item.id === providerId);
  const boardMeetings = board && upcomingMeetings.filter(meeting =>
    board.match.test(meeting.governing_body || bodyById.get(meeting.public_body_id)?.name || ""));
  const evidence = calendarEvidence(providerId, direct, upcomingMeetings.length, boardMeetings?.length);
  const bodyVisibilityCutoff = now - bodyVisibilityDays * 86_400_000;
  const bodyCoverage = (source?.coverageBodies ?? []).map((expectedBody) => {
    const names = [expectedBody.name, ...(expectedBody.aliases ?? [])].map((name) => name.toLowerCase());
    const bodyIds = new Set(bodies
      .filter((body) => body.seed_source_id === providerId && names.some((name) => body.name.toLowerCase().startsWith(name)))
      .map((body) => body.id));
    const bodyMeetings = providerMeetings.filter((meeting) => bodyIds.has(meeting.public_body_id));
    const bodyUpcoming = bodyMeetings.filter((meeting) => isUpcoming(meeting, now));
    const newest = bodyMeetings.at(-1) ?? null;
    const newestTime = parseTime(newest?.meeting_date);
    const visibilityStatus = bodyUpcoming.length > 0
      ? "upcoming_found"
      : newestTime !== null && newestTime >= bodyVisibilityCutoff
        ? "recent_public_observation"
        : newestTime === null
          ? "no_public_meeting_observed"
          : "stale_public_visibility";
    return {
      id: expectedBody.id,
      name: expectedBody.name,
      status: visibilityStatus,
      totalDatedMeetings: bodyMeetings.length,
      upcomingMeetings: bodyUpcoming.length,
      newestKnownMeetingAt: newest?.meeting_date ?? null,
      nextUpcomingAt: bodyUpcoming[0]?.meeting_date ?? null,
    };
  });
  const bodyVisibilityGaps = bodyCoverage.filter((body) => body.status === "no_public_meeting_observed" || body.status === "stale_public_visibility");
  const newestKnownMeeting = providerMeetings.at(-1) ?? null;
  const hasParsedProvider = Boolean(
    (direct?.meetings_parsed ?? 0) > 0 ||
    manual?.status === "parsed" ||
    manual?.status === "partially_parsed",
  );
  const failures = direct?.failures ?? 0;
  const newestKnownMeetingAt = newestKnownMeeting?.meeting_date ?? direct?.newest_meeting_found ?? manual?.newest_meeting_found ?? null;
  const newestKnownTime = parseTime(newestKnownMeetingAt);
  const staleCutoff = now - maxStaleDays * 86_400_000;
  const isAutomatedDailySource = Boolean(source && source.scraperType !== "manual" && (source.directCollectionCadenceDays ?? 1) <= 1);
  const reviewed = upcomingMeetings.flatMap(m => m.meeting_summary?.match(/^Schedule checked on (20\d\d-\d\d-\d\d)\./)?.[1] ?? []);
  // A newer review of one event must not advance the date for older entries.
  const checkedOn = reviewed.sort()[0];
  const staleReview = !!checkedOn && (checkedOn < nevadaDate(staleCutoff) || checkedOn > nevadaDate(now));
  const reviewedOnly = !!checkedOn && reviewed.length === upcomingMeetings.length;
  const freshnessStatus = evidence.confirmedEmpty ? "official_calendar_empty"
    : evidence.boardMissing ? "governing_body_unconfirmed"
    : staleReview ? "stale_calendar_review"
    : evidence.retained ? evidence.failed ? "retained_after_failed_check" : "retained_without_live_dates"
    : reviewedOnly ? "reviewed_calendar"
    : upcomingMeetings.length
    ? "current"
    : !hasParsedProvider
      ? "not_parsed"
      : newestKnownTime === null
        ? "unknown_latest_meeting"
        : newestKnownTime < staleCutoff
          ? "stale_latest_meeting"
          : "recent_past_meeting_only";
  const status = evidence.confirmedEmpty ? "confirmed_empty" : upcomingMeetings.length
    ? "upcoming_found"
    : !source && !direct && !manual
      ? "source_gap"
      : failures > 0
        ? "source_failure"
        : hasParsedProvider
          ? "zero_upcoming_review"
          : "adapter_gap";
  const strictBlocking = Boolean(
    evidence.boardMissing || (isAutomatedDailySource && !evidence.confirmedEmpty &&
      (
        evidence.retained || evidence.failed || staleReview ||
        status === "source_failure" ||
        status === "source_gap" ||
        status === "adapter_gap" ||
        freshnessStatus === "stale_latest_meeting" ||
        freshnessStatus === "stale_calendar_review" ||
        freshnessStatus === "unknown_latest_meeting" ||
        bodyVisibilityGaps.length > 0
      )),
  );

  return {
    providerId,
    providerName: source?.name ?? direct?.provider_name ?? manual?.source_name ?? requiredProvider?.name ?? providerId,
    jurisdiction: source?.jurisdiction ?? direct?.jurisdiction ?? "Jurisdiction pending",
    requiredByStatewideCatalog: Boolean(requiredProvider),
    providerGroup: requiredProvider?.providerGroup ?? null,
    coverageRequirements: coverageRequirements.map((requirement) => ({
      id: requirement.id,
      name: requirement.name,
      kind: requirement.kind,
      communityIds: requirement.communityIds,
    })),
    bodyCoverage,
    boardUpcomingMeetings: boardMeetings?.length ?? null,
    nextBoardMeetingAt: boardMeetings?.[0]?.meeting_date ?? null,
    calendarEvidence: evidence,
    bodyVisibilityGaps: bodyVisibilityGaps.length,
    status,
    freshnessStatus,
    strictBlocking,
    sourceConfigured: Boolean(source || direct || manual),
    sourceCadence: source
      ? {
          scraperType: source.scraperType ?? null,
          directCollectionCadenceDays: source.directCollectionCadenceDays ?? null,
        }
      : null,
    directProviderStatus: direct
      ? {
          meetingsDiscovered: direct.meetings_discovered,
          meetingsParsed: direct.meetings_parsed,
          failures,
        }
      : null,
    manualProviderStatus: manual?.status ?? null,
    totalDatedMeetings: providerMeetings.length,
    upcomingMeetings: upcomingMeetings.length,
    reviewedCalendarEntries: reviewed.length,
    calendarReviewDate: checkedOn ?? null,
    nextUpcomingAt: upcomingMeetings[0]?.meeting_date ?? null,
    newestKnownMeetingAt,
    upcomingExamples: upcomingMeetings.slice(0, 5).map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      meetingDate: meeting.meeting_date,
      sourceUrl: meeting.source_urls[0] ?? null,
    })),
    nextAction:
      evidence.confirmedEmpty ? "The official calendar lists no upcoming events. Recheck on the next run."
        : evidence.boardMissing ? "Check the governing board directly. Other committees cannot confirm a board date."
        : evidence.retained ? "Check the host before attending. The live refresh did not confirm saved dates."
        : reviewedOnly
        ? `Recheck the linked official calendar. The saved schedule was last confirmed on ${checkedOn}.`
        : status === "upcoming_found"
        ? bodyVisibilityGaps.length
          ? `Review ${bodyVisibilityGaps.length} expected school calendar channel${bodyVisibilityGaps.length === 1 ? "" : "s"} with no recent public parent-organization meeting evidence.`
          : "Continue daily monitoring."
        : strictBlocking
          ? "Blocking daily freshness gap: inspect the official calendar, refresh the source, or repair the adapter before trusting coverage."
        : status === "zero_upcoming_review"
          ? "Check the official calendar for a legitimately empty horizon, a late-posted agenda, or a date/parser change."
          : status === "source_failure"
            ? "Inspect the failed source retrieval before treating the calendar as empty."
            : status === "adapter_gap"
              ? "Add or repair the provider adapter; the configured source is not producing dated meetings."
              : "Register an official meeting calendar source.",
  };
}).sort((left, right) => left.jurisdiction.localeCompare(right.jurisdiction) || left.providerName.localeCompare(right.providerName));

const totals = {
  requiredJurisdictions: coverage.jurisdictions?.length ?? 0,
  requiredProviders: requiredProviders.length,
  configuredRequiredProviders: requiredProviders.filter((provider) => sourceById.has(provider.id)).length,
  configuredProviders: rows.filter((row) => row.sourceConfigured).length,
  providersWithUpcomingMeetings: rows.filter((row) => row.status === "upcoming_found").length,
  upcomingMeetings: rows.reduce((total, row) => total + row.upcomingMeetings, 0),
  zeroUpcomingReview: rows.filter((row) => row.status === "zero_upcoming_review").length,
  sourceFailures: rows.filter((row) => row.status === "source_failure").length,
  adapterGaps: rows.filter((row) => row.status === "adapter_gap").length,
  sourceGaps: rows.filter((row) => row.status === "source_gap").length,
  strictBlockingProviders: rows.filter((row) => row.strictBlocking).length,
  staleLatestMeetingProviders: rows.filter((row) => row.freshnessStatus === "stale_latest_meeting").length,
  recentPastOnlyProviders: rows.filter((row) => row.freshnessStatus === "recent_past_meeting_only").length,
  monitoredSchoolBodies: rows.reduce((total, row) => total + row.bodyCoverage.length, 0),
  schoolBodyVisibilityGaps: rows.reduce((total, row) => total + row.bodyVisibilityGaps, 0),
};

mkdirSync(GENERATED_DIR, { recursive: true });
writeFileSync(OUTPUT_PATH, `${JSON.stringify({ generatedAt, strict, maxStaleDays, sourceHealthVersion: 1, totals, rows }, null, 2)}\n`);
console.log(JSON.stringify(totals, null, 2));
console.log(`Wrote ${path.relative(process.cwd(), OUTPUT_PATH)}`);

if (strict && (!sources.length || !requiredProviders.length || !directProviders.length || totals.strictBlockingProviders > 0)) {
  console.error("Upcoming meeting coverage strict audit failed:");
  for (const row of rows.filter((row) => row.strictBlocking).slice(0, 25)) {
    console.error(`- ${row.providerName} (${row.jurisdiction}): ${row.status}/${row.freshnessStatus}; newest ${row.newestKnownMeetingAt ?? "unknown"}`);
  }
  process.exit(1);
}
