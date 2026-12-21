import Link from "next/link";
import {WatchSummary} from "@/components/domain/meeting-watch";
import {readWatch} from "@/lib/meeting-watch/read";
import {watches,watchHref} from "@/lib/meeting-watch/registry";
import { CalendarDays, MapPin, Search, SlidersHorizontal } from "lucide-react";

import { CivicEventCard } from "@/components/domain/civic-event-card";
import { ActionLabel, ThumbsUpIcon } from "@/components/ui/action-icons";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { readPublicHealth } from "@/lib/dataops/public-health";
import { trackedBoards } from "@/lib/dataops/calendar-evidence";
import { PageIntro } from "@/components/ui/page-intro";
import { PaginationNav } from "@/components/ui/pagination-nav";
import { canUserApproveEventProposal, canUserCreateCommunityEvent } from "@/lib/auth/guards";
import { isGuestUser } from "@/lib/auth/session";
import { getCommunityById, getDefaultCommunityForUser, seededCommunities } from "@/lib/community/communities";
import { approveEventProposal, supportEventProposal } from "@/lib/community/event-actions";
import { getOpenEventProposals, MIN_PROPOSAL_SUPPORTERS } from "@/lib/community/event-proposals";
import {
  getCivicEventsForBrowse,
  type CivicEventBrowseMode,
  type CivicEventBrowseSort,
  type CivicEventBrowseSource,
  type CivicEventBrowseStatus,
  type CivicEventBrowseType,
} from "@/lib/events/civic-events";
import { getCurrentUser } from "@/lib/server/auth-session";
import type { CivicEvent } from "@/lib/events/types";
import { civicEventDay, formatCivicEventDate } from "@/lib/events/lifecycle";
import { MEETING_CATEGORIES, normalizeMeetingCategory, type MeetingCategory } from "@/lib/events/meeting-categories";

type EventsPageProps = {
  searchParams?: Promise<{
    communityId?: string;
    meetingCategory?: string;
    status?: string;
    source?: string;
    type?: string;
    mode?: string;
    dateFrom?: string;
    dateTo?: string;
    linkedTo?: string;
    sort?: string;
    event?: string;
    eventError?: string;
    denied?: string;
    page?: string;
  }>;
};

const EVENTS_PER_PAGE = 24;

function normalizeStatus(value: string | undefined): CivicEventBrowseStatus {
  if (value === "all" || value === "completed" || value === "changed" || value === "sources") return value;
  return "upcoming";
}

function normalizeSource(value: string | undefined): CivicEventBrowseSource {
  return value === "official" || value === "community" ? value : "all";
}

function normalizeType(value: string | undefined): CivicEventBrowseType {
  return value === "official_meeting" || value === "public_hearing" || value === "rally" || value === "forum" || value === "election_deadline" || value === "community_event" ? value : "all";
}

function normalizeMode(value: string | undefined): CivicEventBrowseMode {
  return value === "virtual" || value === "in_person" || value === "hybrid" ? value : "all";
}

function normalizeSort(value: string | undefined): CivicEventBrowseSort {
  return value === "soonest" || value === "recent" || value === "recommended" ? value : "official-first";
}

function buildEventsHref({
  communityId,
  meetingCategory,
  status,
  source,
  type,
  mode,
  dateFrom,
  dateTo,
  linkedTo,
  sort,
  page,
}: {
  communityId?: string;
  meetingCategory?: MeetingCategory;
  status?: CivicEventBrowseStatus;
  source?: CivicEventBrowseSource;
  type?: CivicEventBrowseType;
  mode?: CivicEventBrowseMode;
  dateFrom?: string;
  dateTo?: string;
  linkedTo?: string;
  sort?: CivicEventBrowseSort;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (communityId) params.set("communityId", communityId);
  if (meetingCategory && meetingCategory !== "all") params.set("meetingCategory", meetingCategory);
  if (status && status !== "upcoming") params.set("status", status);
  if (source && source !== "all") params.set("source", source);
  if (type && type !== "all") params.set("type", type);
  if (mode && mode !== "all") params.set("mode", mode);
  if (dateFrom?.trim()) params.set("dateFrom", dateFrom.trim());
  if (dateTo?.trim()) params.set("dateTo", dateTo.trim());
  if (linkedTo?.trim()) params.set("linkedTo", linkedTo.trim());
  if (sort && (sort !== "official-first" || status === "completed")) params.set("sort", sort);
  if (page && page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/events?${query}` : "/events";
}

function renderDayKey(event: CivicEvent) {
  if (!event.startsAt) return "Official calendars and undated records";
  return formatCivicEventDate(event.startsAt, true);
}

function DateTile({ startsAt }: { startsAt: string | null }) {
  const day = startsAt && civicEventDay(startsAt);
  if (!day) return <span className="dd-icon"><CalendarDays size={21} aria-hidden /></span>;
  const date = new Date(day + "T12:00:00Z");
  return (
    <span aria-hidden className="grid h-14 w-14 shrink-0 place-content-center rounded-2xl bg-[var(--dd-blue-soft)] text-center text-[var(--dd-blue)]">
      <span className="text-[11px] font-bold uppercase tracking-widest">{date.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}</span>
      <span className="text-2xl font-bold leading-6">{date.getUTCDate()}</span>
    </span>
  );
}

function groupEvents(events: CivicEvent[]) {
  return events.reduce<Record<string, CivicEvent[]>>((groups, event) => {
    const key = renderDayKey(event);
    groups[key] = [...(groups[key] ?? []), event];
    return groups;
  }, {});
}

function EventCountSummary({ events }: { events: CivicEvent[] }) {
  const missingMinutesCount = events.filter((event) => event.isOfficialMeeting && !event.parentOrganizationEvent && event.status === "completed" && !event.minutesUrl).length;
  const completedCount = events.filter((event) => event.status === "completed").length;
  const upcomingCount = events.filter((event) => event.status === "upcoming" && event.startsAt).length;
  const sourceRegistryCount = events.filter((event) => event.sourceProvider === "public_meeting_source_registry").length;

  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div className="dd-tile flex flex-col justify-between p-3">
        <p className="text-xs font-semibold text-[var(--dd-muted)]">Past meetings without minutes linked</p>
        <p className="mt-2 text-2xl font-semibold text-[var(--dd-text)]">{missingMinutesCount}</p>
      </div>
      <div className="dd-tile flex flex-col justify-between p-3">
        <p className="text-xs font-semibold text-[var(--dd-muted)]">Upcoming dates</p>
        <p className="mt-2 text-2xl font-semibold text-[var(--dd-text)]">{upcomingCount}</p>
      </div>
      <div className="dd-tile flex flex-col justify-between p-3">
        <p className="text-xs font-semibold text-[var(--dd-muted)]">Past dates</p>
        <p className="mt-2 text-2xl font-semibold text-[var(--dd-text)]">{completedCount}</p>
      </div>
      <div className="dd-tile flex flex-col justify-between p-3">
        <p className="text-xs font-semibold text-[var(--dd-muted)]">Calendar sources</p>
        <p className="mt-2 text-2xl font-semibold text-[var(--dd-text)]">{sourceRegistryCount}</p>
      </div>
    </section>
  );
}

function getEventSuccessMessage(value: string | undefined) {
  switch (value) {
    case "created":
      return "Event published. It now appears in this community calendar and on My Community.";
    case "rsvp-saved":
      return "RSVP saved. You can open the event to confirm attendance and participate once you arrive.";
    case "attendance-confirmed":
      return "Attendance confirmed. Event posting and attendee sentiment are now unlocked for this event where applicable.";
    case "post-created":
      return "Your event post is live on the event page and in the main feed.";
    case "sentiment-saved":
      return "Your attendee sentiment has been added to the event totals.";
    case "statement-saved":
      return "Your event statement has been recorded.";
    case "proposed":
      return "Your civic event proposal is live. It becomes an official event once it reaches enough support or is approved by a trusted citizen.";
    case "proposal-supported":
      return "Your support was added to that civic event proposal.";
    case "proposal-promoted":
      return "The proposal reached the threshold and is now an official event.";
    default:
      return null;
  }
}

function getEventErrorMessage(value: string | undefined) {
  switch (value) {
    case "attendance":
      return "Attendance could not be confirmed yet. Make sure you marked Attending and are at the event during its active window.";
    case "posting":
      return "Event posting is only available for confirmed attendees during the event and shortly after it ends.";
    case "sentiment":
      return "Attendee sentiment is only available for confirmed attendees at eligible events.";
    case "statement":
      return "Event statements are only available for confirmed attendees at eligible events.";
    case "content":
      return "Event posts need a little more detail before they can be published.";
    case "proposalMissing":
      return "That proposal is no longer available.";
    case "proposalApproval":
      return "Only trusted citizens or admins can approve event proposals.";
    case "invalid":
      return "That event action could not be completed.";
    default:
      return value ? "That event action is not available from this view." : null;
  }
}

function getDeniedMessage(value: string | undefined) {
  switch (value) {
    case "create-event":
      return "Your account cannot create events from this view.";
    case "guest":
      return "Guest browsing is read-only. Create an account and verify to support proposals or RSVP to events.";
    default:
      return null;
  }
}

export default async function EventsPage({ searchParams }: EventsPageProps) {
  const user = await getCurrentUser();
  const params = searchParams ? await searchParams : undefined;
  const defaultCommunity = getDefaultCommunityForUser(user);
  const selectedCommunityId = getCommunityById(params?.communityId)?.id;
  const currentCommunity = selectedCommunityId ? getCommunityById(selectedCommunityId) ?? defaultCommunity : null;
  const selectedStatus = normalizeStatus(params?.status);
  const selectedMeetingCategory = normalizeMeetingCategory(params?.meetingCategory);
  const categoryInfo = MEETING_CATEGORIES.find((category) => category.value === selectedMeetingCategory)!;
  const selectedSource = normalizeSource(params?.source);
  const selectedType = normalizeType(params?.type);
  const selectedMode = normalizeMode(params?.mode);
  const selectedDateFrom = params?.dateFrom ?? "";
  const selectedDateTo = params?.dateTo ?? "";
  const selectedLinkedTo = params?.linkedTo ?? "";
  const selectedSort = params?.sort ? normalizeSort(params.sort) : selectedStatus === "completed" ? "recent" : "official-first";
  const requestedPage = Math.max(1, Number.parseInt(params?.page ?? "1", 10) || 1);
  const guestMode = isGuestUser(user);
  const canCreateEvents = await canUserCreateCommunityEvent(user);
  const canApproveProposals = canUserApproveEventProposal(user);
  const [events, allCommunityEvents, proposals] = await Promise.all([
    getCivicEventsForBrowse(user, {
      communityId: selectedCommunityId,
      meetingCategory: selectedMeetingCategory,
      status: selectedStatus,
      source: selectedSource,
      type: selectedType,
      mode: selectedMode,
      dateFrom: selectedDateFrom,
      dateTo: selectedDateTo,
      linkedTo: selectedLinkedTo,
      sort: selectedSort,
    }),
    getCivicEventsForBrowse(user, { communityId: selectedCommunityId, status: "all", source: "all", type: "all", sort: "official-first" }),
    selectedCommunityId ? getOpenEventProposals(selectedCommunityId) : Promise.resolve([]),
  ]);
  const totalPages = Math.max(1, Math.ceil(events.length / EVENTS_PER_PAGE));
  const currentPage = Math.min(requestedPage, totalPages);
  const visibleEvents = events.slice((currentPage - 1) * EVENTS_PER_PAGE, currentPage * EVENTS_PER_PAGE);
  const groupedEvents = groupEvents(visibleEvents);
  const upcomingBodies = new Set(allCommunityEvents.filter((event) => event.isOfficialMeeting && event.status === "upcoming").map((event) => event.hostName));
  const calendarSources = allCommunityEvents.filter((event) => event.sourceProvider === "public_meeting_source_registry");
  const bodiesWithoutUpcoming = new Set(calendarSources.filter((event) => !upcomingBodies.has(event.hostName)).map((event) => event.hostName));
  const newestRecordUpdate = allCommunityEvents.reduce((latest, event) => Math.max(latest, Date.parse(event.lastFetchedAt ?? "") || 0), 0);
  const eventsHref = (options: Parameters<typeof buildEventsHref>[0]) => buildEventsHref({ meetingCategory: selectedMeetingCategory, ...options });
  const returnPath = eventsHref({
    communityId: selectedCommunityId,
    status: selectedStatus,
    source: selectedSource,
    type: selectedType,
    mode: selectedMode,
    dateFrom: selectedDateFrom,
    dateTo: selectedDateTo,
    linkedTo: selectedLinkedTo,
    sort: selectedSort,
    page: currentPage,
  });
  const statusTabs = [
    { label: "All", href: eventsHref({ communityId: selectedCommunityId, status: "all", source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedStatus === "all" },
    { label: "Upcoming", href: eventsHref({ communityId: selectedCommunityId, status: "upcoming", source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedStatus === "upcoming" },
    { label: "Archive", href: eventsHref({ communityId: selectedCommunityId, status: "completed", source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedStatus === "completed" ? selectedSort : "recent" }), active: selectedStatus === "completed" },
  ];
  statusTabs.push(
    { label: "Changed schedule", href: eventsHref({ communityId: selectedCommunityId, status: "changed", source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedStatus === "changed" },
    { label: "Official calendars", href: eventsHref({ communityId: selectedCommunityId, status: "sources", source: "official", linkedTo: selectedLinkedTo }), active: selectedStatus === "sources" },
  );
  const sourceTabs = [
    { label: "All sources", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: "all", type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedSource === "all" },
    { label: "Official / source-backed", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: "official", type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedSource === "official" },
    { label: "Community events", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: "community", type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedSource === "community" },
  ];
  const typeTabs = [
    { label: "All types", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "all", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "all" },
    { label: "Official meeting", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "official_meeting", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "official_meeting" },
    { label: "Public hearing", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "public_hearing", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "public_hearing" },
    { label: "Forum", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "forum", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "forum" },
    { label: "Rally", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "rally", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "rally" },
    { label: "Election deadline", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "election_deadline", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "election_deadline" },
    { label: "Community event", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: "community_event", mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedType === "community_event" },
  ];
  const modeTabs = [
    { label: "Any format", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: "all", dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedMode === "all" },
    { label: "Virtual", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: "virtual", dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedMode === "virtual" },
    { label: "In-person", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: "in_person", dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedMode === "in_person" },
    { label: "Hybrid", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: "hybrid", dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort }), active: selectedMode === "hybrid" },
  ];
  const sortTabs = [
    { label: "Official first", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: "official-first" }), active: selectedSort === "official-first" },
    { label: "Soonest", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: "soonest" }), active: selectedSort === "soonest" },
    { label: "Recent", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: "recent" }), active: selectedSort === "recent" },
    { label: "Recommended", href: eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: "recommended" }), active: selectedSort === "recommended" },
  ];
  const deniedMessage = getDeniedMessage(params?.denied);
  const eventSuccessMessage = getEventSuccessMessage(params?.event);
  const eventErrorMessage = getEventErrorMessage(params?.eventError);
  const board = trackedBoards.find(b => b.communityId === selectedCommunityId);
  const now=Date.now();
  const showWatch=selectedStatus==="upcoming"&&selectedSource!=="community";
  const [report,watch]=await Promise.all([board?readPublicHealth():null,
    showWatch&&selectedCommunityId?readWatch(selectedCommunityId,now):null]);
  const evidence = report?.health.calendars.boards.find(b => b.id === board?.id);

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-10">
      <PageIntro
        eyebrow="Local government, within reach"
        title={currentCommunity ? `Meetings in ${currentCommunity.name}` : "Meetings near you"}
        description="Find upcoming dates, read agendas and see how to take part."
        meta={
          <>
            <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">{currentCommunity?.name ?? "All known events"}</span>
            <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">Official meetings included</span>
            {guestMode ? <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">Guest browse · Read only</span> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-3">
            <Link href={`/my-community?communityId=${selectedCommunityId ?? defaultCommunity.id}`} className="dd-button-secondary inline-flex rounded-xl px-4 py-2.5 text-sm font-semibold">
              Back to My Community
            </Link>
            {canCreateEvents ? (
              <Link href={`/events/create?communityId=${selectedCommunityId ?? defaultCommunity.id}`} className="dd-button-primary inline-flex rounded-xl px-4 py-2.5 text-sm font-semibold">
                {user.role === "citizen" ? "Create or propose event" : "Create event"}
              </Link>
            ) : null}
          </div>
        }
      />

      {watch?<WatchSummary view={watch} now={now}/>:showWatch&&!selectedCommunityId?
        <nav className="dd-panel flex flex-wrap items-center gap-x-5 gap-y-2 p-4 text-sm" aria-label="Meeting watch">
          <span className="font-bold">Meeting watch</span>
          {watches.map(w=><Link key={w.id} href={watchHref(w.id)} className="py-2 font-semibold text-[var(--dd-blue)]">{w.name} dates and agendas →</Link>)}
        </nav>:null}
      {deniedMessage ? (
        <section role="alert" className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm text-[var(--dd-amber)]">
          {deniedMessage}
        </section>
      ) : null}
      {eventSuccessMessage ? (
        <section role="status" className="rounded-2xl bg-[var(--dd-teal-soft)] p-4 text-sm text-[var(--dd-teal)]">
          {eventSuccessMessage}
        </section>
      ) : null}
      {eventErrorMessage ? (
        <section role="alert" className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm text-[var(--dd-amber)]">
          {eventErrorMessage}
        </section>
      ) : null}

      <section className="dd-panel space-y-4 rounded-3xl p-4 sm:p-6">
        <form action="/events" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="meetingCategory" value={selectedMeetingCategory} />
          <input type="hidden" name="status" value={selectedStatus} />
          <input type="hidden" name="source" value={selectedSource} />
          <input type="hidden" name="type" value={selectedType} />
          <input type="hidden" name="mode" value={selectedMode} />
          <input type="hidden" name="sort" value={selectedSort} />
          {selectedDateFrom ? <input type="hidden" name="dateFrom" value={selectedDateFrom} /> : null}
          {selectedDateTo ? <input type="hidden" name="dateTo" value={selectedDateTo} /> : null}
          {selectedLinkedTo ? <input type="hidden" name="linkedTo" value={selectedLinkedTo} /> : null}
          <div className="min-w-0 flex-1 basis-52 text-sm font-semibold">
            <label className="flex items-center gap-1.5" htmlFor="meeting-community"><MapPin size={16} aria-hidden className="text-[var(--dd-blue)]" />Your community</label>
            <select id="meeting-community" name="communityId" defaultValue={selectedCommunityId ?? ""} className="dd-input mt-2 block h-11 w-full rounded-xl px-3 text-base">
              <option value="">All communities</option>
              {seededCommunities.map((community) => <option key={community.id} value={community.id}>{community.name}</option>)}
            </select>
          </div>
          <button className="dd-button-primary inline-flex min-h-11 flex-auto items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold sm:flex-none"><Search size={16} aria-hidden />Find meetings</button>
        </form>
        <div>
          <p className="mb-2 text-sm font-semibold">Start with the decisions you care about</p>
          <FilterTabs navigation="document" tabs={MEETING_CATEGORIES.map((category) => ({
            label: category.label,
            href: eventsHref({ communityId: selectedCommunityId, meetingCategory: category.value, status: selectedStatus, source: category.value === "all" ? "all" : "official", linkedTo: selectedLinkedTo, dateFrom: selectedDateFrom, dateTo: selectedDateTo, sort: selectedSort }),
            active: selectedMeetingCategory === category.value,
          }))} />
          <p className="mt-2 text-sm leading-6 text-[var(--dd-muted)]">{categoryInfo.description}</p>
        </div>
        <div className="space-y-3 border-t border-[var(--dd-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="dd-kicker">Browse</h2>
            <p className="text-sm text-[var(--dd-muted)]">Upcoming dates, past meetings and official calendars</p>
          </div>
          <FilterTabs navigation="document" tabs={statusTabs} />
          <details className="text-[var(--dd-blue)]" open={selectedSource === "community" || selectedType !== "all" || selectedMode !== "all" || (selectedSort !== "official-first" && selectedSort !== "recent")}>
            <summary className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold"><SlidersHorizontal size={16} aria-hidden />More filters: event type, format, and order</summary>
            <div className="mt-4 space-y-4">
              <FilterTabs navigation="document" tabs={sourceTabs} />
              <FilterTabs navigation="document" tabs={typeTabs} />
              <FilterTabs navigation="document" tabs={modeTabs} />
              <FilterTabs navigation="document" tabs={sortTabs} />
            </div>
          </details>
          <form action="/events" className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_2fr_auto]">
            {selectedCommunityId ? <input type="hidden" name="communityId" value={selectedCommunityId} /> : null}
            {selectedMeetingCategory !== "all" ? <input type="hidden" name="meetingCategory" value={selectedMeetingCategory} /> : null}
            {selectedStatus !== "upcoming" ? <input type="hidden" name="status" value={selectedStatus} /> : null}
            {selectedSource !== "all" ? <input type="hidden" name="source" value={selectedSource} /> : null}
            {selectedType !== "all" ? <input type="hidden" name="type" value={selectedType} /> : null}
            {selectedMode !== "all" ? <input type="hidden" name="mode" value={selectedMode} /> : null}
            {selectedSort !== "official-first" || selectedStatus === "completed" ? <input type="hidden" name="sort" value={selectedSort} /> : null}
            <label className="min-w-0 text-sm font-semibold">
              From
              <input type="date" name="dateFrom" defaultValue={selectedDateFrom} className="dd-input mt-1.5 block h-11 min-w-0 w-full rounded-xl px-2 text-sm font-normal sm:px-3 sm:text-base" />
            </label>
            <label className="min-w-0 text-sm font-semibold">
              To
              <input type="date" name="dateTo" defaultValue={selectedDateTo} className="dd-input mt-1.5 block h-11 min-w-0 w-full rounded-xl px-2 text-sm font-normal sm:px-3 sm:text-base" />
            </label>
            <label className="col-span-2 min-w-0 text-sm font-semibold lg:col-span-1">
              Meeting, committee, agency, official, or issue
              <input name="linkedTo" defaultValue={selectedLinkedTo} placeholder="Example: cannabis, taxation, school board" className="dd-input mt-1.5 block h-11 min-w-0 w-full rounded-xl px-2 text-sm font-normal sm:px-3 sm:text-base" />
            </label>
            <button className="dd-button-secondary col-span-2 min-h-11 self-end rounded-xl px-5 text-sm font-semibold lg:col-span-1">
              Apply
            </button>
          </form>
        </div>
      </section>

      <section className="border-l-2 border-[var(--dd-blue)] pl-4 text-sm leading-6 text-[var(--dd-muted)]">
        <p>
          {report?.status === "overdue" ? "The daily data update is overdue." :
            watch ? "The results below come from the daily meeting archive. Meeting watch checks for changes between updates." :
            evidence?.status === "no_board_date" ? "We could not confirm the next " + board?.name + " meeting." :
            evidence?.status === "saved" ? "The last check could not confirm saved dates for the " + board?.name + "." :
            "Coverage is still growing."} Confirm dates and participation details with the host.
          {" "}<Link className="font-semibold underline underline-offset-4" href="/data-health#meetings">Data health</Link> ·
          {" "}<a href={eventsHref({ communityId: selectedCommunityId, status: "sources", source: "official" })} className="font-semibold underline underline-offset-4">Official calendars</a>
        </p>
        <details className="mt-1">
          <summary className="cursor-pointer font-semibold text-[var(--dd-blue)]">Coverage and source updates</summary>
          <div className="mt-3 space-y-3">
            <p>
              {bodiesWithoutUpcoming.size} public {bodiesWithoutUpcoming.size === 1 ? "body has" : "bodies have"} an official calendar linked but no upcoming dated meeting imported here.
              That does not mean no meeting is scheduled.
            </p>
            <p>
              Past meetings move into the archive automatically. Their agendas, minutes, and linked actions remain available as records are added.
              {newestRecordUpdate ? ` The latest record update was ${formatCivicEventDate(new Date(newestRecordUpdate).toISOString(), true)}. Individual calendars may differ.` : " Source freshness is not confirmed here."}
            </p>
            <EventCountSummary events={allCommunityEvents} />
            <a href={eventsHref({ communityId: selectedCommunityId, status: "completed", source: "official", sort: "recent" })} className="inline-flex font-semibold underline underline-offset-4">Review past meetings and minutes</a>
          </div>
        </details>
      </section>

      {proposals.length && selectedMeetingCategory === "all" ? (
        <section className="dd-panel rounded-3xl p-4 sm:p-6">
          <div>
            <p className="dd-kicker">Civic event proposals</p>
            <h2 className="mt-2 text-2xl font-semibold text-[var(--dd-text)]">Pending higher-trust events</h2>
            <p className="mt-2 text-sm text-[var(--dd-muted)]">
              Citizen-proposed civic events need {MIN_PROPOSAL_SUPPORTERS} supporters or a trusted citizen approval before going live.
            </p>
          </div>
          <div className="grid gap-4 mt-4">
            {proposals.slice(0, 4).map((proposal) => {
              const viewerSupported = proposal.supporterUserIds.includes(user.id);
              return (
                <article key={proposal.id} className="dd-tile p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--dd-amber-soft)] px-3 py-1 text-xs font-semibold text-[var(--dd-amber)]">Proposal</span>
                    <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">{proposal.eventType}</span>
                    <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">
                      {proposal.supporterUserIds.length} supporter{proposal.supporterUserIds.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold text-[var(--dd-text)]">{proposal.title}</h3>
                  <p className="mt-2 text-sm text-[var(--dd-muted)]">
                    {new Date(proposal.startsAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {proposal.jurisdictionName}
                  </p>
                  <p className="mt-3 text-sm leading-6 text-[var(--dd-muted)]">{proposal.description}</p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {!guestMode ? (
                      <form action={supportEventProposal}>
                        <input type="hidden" name="proposalId" value={proposal.id} />
                        <input type="hidden" name="returnPath" value={returnPath} />
                        <FormSubmitButton
                          idleLabel={<ActionLabel icon={<ThumbsUpIcon className="h-4 w-4" />}>{viewerSupported ? "Supported" : "Support proposal"}</ActionLabel>}
                          pendingLabel={<ActionLabel icon={<ThumbsUpIcon className="h-4 w-4" />}>Saving...</ActionLabel>}
                          disabled={viewerSupported}
                          className={viewerSupported ? "dd-chip-accent rounded-xl px-4 py-2.5 text-sm font-semibold" : "dd-button-secondary rounded-xl px-4 py-2.5 text-sm font-semibold"}
                        />
                      </form>
                    ) : null}
                    {canApproveProposals ? (
                      <form action={approveEventProposal}>
                        <input type="hidden" name="proposalId" value={proposal.id} />
                        <input type="hidden" name="returnPath" value={returnPath} />
                        <FormSubmitButton idleLabel="Approve as trusted citizen" pendingLabel="Approving..." className="dd-button-primary rounded-xl px-4 py-2.5 text-sm font-semibold" />
                      </form>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="space-y-6">
        {events.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="text-sm text-[var(--dd-muted)]">
              Showing {visibleEvents.length} of {events.length} matching events
            </p>
          </div>
        ) : null}
        {Object.entries(groupedEvents).length ? (
          Object.entries(groupedEvents).map(([dayLabel, dayEvents]) => (
            <section key={dayLabel} className="space-y-3">
              <div className="flex items-center gap-3">
                <DateTile startsAt={dayEvents[0].startsAt} />
                <div className="min-w-0 flex-1">
                  <p className="dd-kicker">{selectedStatus === "completed" ? "Archive" : selectedStatus === "sources" ? "Official calendars" : "Events"}</p>
                  <h2 className="mt-1 text-xl font-bold tracking-tight">{dayLabel}</h2>
                </div>
                <span className="dd-chip shrink-0 rounded-full px-3 py-1 text-xs font-semibold">
                  {dayEvents.length} event{dayEvents.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="grid gap-4">
                {dayEvents.map((event) => (
                  <CivicEventCard key={event.id} event={event} returnPath={returnPath} showQuickRsvp guestMode={guestMode} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <section className="dd-panel rounded-3xl p-5 text-sm leading-6 text-[var(--dd-muted)]">
            <h2 className="text-lg font-semibold text-[var(--dd-text)]">{selectedStatus === "upcoming" ? watch ? "No dates in the daily archive match these filters." : "No upcoming dates match these filters." : "No records match these filters."}</h2>
            <p className="mt-2">
              {selectedMeetingCategory !== "all" ? `No matching records in ${categoryInfo.label.toLowerCase()} are available for this selection. ` : ""}
              A missing listing does not confirm that no meeting is scheduled. Check the host’s calendar for dates and participation details.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href={eventsHref({ communityId: selectedCommunityId, meetingCategory: selectedStatus === "sources" ? "all" : selectedMeetingCategory, status: "sources", source: "official" })} className="dd-button-primary rounded-xl px-4 py-2.5 font-semibold">{selectedStatus === "sources" ? "All official calendars" : "Find an official calendar"}</a>
              <a href={eventsHref({ communityId: selectedCommunityId, meetingCategory: "all", status: selectedStatus })} className="dd-button-secondary rounded-xl px-4 py-2.5 font-semibold">Browse all categories</a>
            </div>
          </section>
        )}
        {totalPages > 1 ? (
          <div className="dd-panel rounded-3xl px-4 sm:px-6">
            <PaginationNav
              navigation="document"
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={events.length}
              itemLabel="events"
              previousHref={currentPage > 1 ? eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort, page: currentPage - 1 }) : null}
              nextHref={currentPage < totalPages ? eventsHref({ communityId: selectedCommunityId, status: selectedStatus, source: selectedSource, type: selectedType, mode: selectedMode, dateFrom: selectedDateFrom, dateTo: selectedDateTo, linkedTo: selectedLinkedTo, sort: selectedSort, page: currentPage + 1 }) : null}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
