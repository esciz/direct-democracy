import Link from "next/link";

import { CivicEventCard } from "@/components/domain/civic-event-card";
import { ActionLabel, ThumbsUpIcon } from "@/components/ui/action-icons";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { FilterTabs } from "@/components/ui/filter-tabs";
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
import { formatCivicEventDate } from "@/lib/events/lifecycle";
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
    <section className="grid gap-3 md:grid-cols-4">
      <div className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Past meetings without minutes linked</p>
        <p className="mt-2 text-2xl font-semibold text-ink">{missingMinutesCount}</p>
      </div>
      <div className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Upcoming dates</p>
        <p className="mt-2 text-2xl font-semibold text-ink">{upcomingCount}</p>
      </div>
      <div className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Past dates</p>
        <p className="mt-2 text-2xl font-semibold text-ink">{completedCount}</p>
      </div>
      <div className="rounded-[1.25rem] border border-white/70 bg-white/85 p-4 shadow-card backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Calendar sources</p>
        <p className="mt-2 text-2xl font-semibold text-ink">{sourceRegistryCount}</p>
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

  return (
    <div className="space-y-8 py-8">
      <PageIntro
        eyebrow="Local government, within reach"
        title={currentCommunity ? `Meetings in ${currentCommunity.name}` : "Meetings near you"}
        description="Find the school boards, zoning hearings, and small committees shaping your community. See what is coming up, read the agenda, and find out how to take part."
        meta={
          <>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{currentCommunity?.name ?? "All known events"}</span>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">Official meetings included</span>
            {guestMode ? <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">Guest browse · Read only</span> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-3">
            <Link href={`/my-community?communityId=${selectedCommunityId ?? defaultCommunity.id}`} className="inline-flex rounded-full border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-civic-500 hover:text-civic-700">
              Back to My Community
            </Link>
            {canCreateEvents ? (
              <Link href={`/events/create?communityId=${selectedCommunityId ?? defaultCommunity.id}`} className="inline-flex rounded-full bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800">
                {user.role === "citizen" ? "Create or propose event" : "Create event"}
              </Link>
            ) : null}
          </div>
        }
      />

      {deniedMessage ? (
        <section className="rounded-[1.75rem] border border-orange-200 bg-orange-50 p-5 text-sm text-orange-900 shadow-card">
          {deniedMessage}
        </section>
      ) : null}
      {eventSuccessMessage ? (
        <section className="rounded-[1.75rem] border border-civic-200 bg-civic-50 p-5 text-sm text-civic-900 shadow-card">
          {eventSuccessMessage}
        </section>
      ) : null}
      {eventErrorMessage ? (
        <section className="rounded-[1.75rem] border border-orange-200 bg-orange-50 p-5 text-sm text-orange-900 shadow-card">
          {eventErrorMessage}
        </section>
      ) : null}

      <section className="space-y-5 rounded-[1.75rem] border border-white/10 bg-white/5 p-5 sm:p-6">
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
          <div className="min-w-0 flex-1 text-sm font-semibold text-slate-200">
            <label htmlFor="meeting-community">Your community</label>
            <select id="meeting-community" name="communityId" defaultValue={selectedCommunityId ?? ""} className="mt-2 block w-full rounded-2xl border border-white/15 bg-slate-950 px-3 py-3 text-sm text-slate-100">
              <option value="">All communities</option>
              {seededCommunities.map((community) => <option key={community.id} value={community.id}>{community.name}</option>)}
            </select>
          </div>
          <button className="rounded-full bg-[linear-gradient(135deg,#34d399,#22d3ee)] px-5 py-3 text-sm font-semibold text-slate-950">Find meetings</button>
        </form>
        <div>
          <p className="mb-3 text-sm font-semibold text-slate-200">Start with the decisions you care about</p>
          <FilterTabs navigation="document" tabs={MEETING_CATEGORIES.map((category) => ({
            label: category.label,
            href: eventsHref({ communityId: selectedCommunityId, meetingCategory: category.value, status: selectedStatus, source: category.value === "all" ? "all" : "official", linkedTo: selectedLinkedTo, dateFrom: selectedDateFrom, dateTo: selectedDateTo, sort: selectedSort }),
            active: selectedMeetingCategory === category.value,
          }))} />
          <p className="mt-3 text-sm leading-6 text-slate-400">{categoryInfo.description}</p>
        </div>
      </section>

      <section className="rounded-[1.5rem] border border-amber-300/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
        <p>
          Coverage is still growing. Confirm the latest date, access, and comment instructions with the host before attending.
          {" "}<a href={eventsHref({ communityId: selectedCommunityId, status: "sources", source: "official" })} className="font-semibold underline underline-offset-4">Official calendars</a>
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold">Coverage and source updates</summary>
          <div className="mt-3 space-y-3">
            <p>
              {bodiesWithoutUpcoming.size} public {bodiesWithoutUpcoming.size === 1 ? "body has" : "bodies have"} an official calendar linked but no upcoming dated meeting imported here.
              That does not mean no meeting is scheduled.
            </p>
            <p>
              Past meetings move into the archive automatically. Their agendas, minutes, and linked actions remain available as records are added.
              {newestRecordUpdate ? ` The latest record update was ${formatCivicEventDate(new Date(newestRecordUpdate).toISOString(), true)}; this does not confirm every calendar was checked.` : " Source freshness is not confirmed here."}
            </p>
            <EventCountSummary events={allCommunityEvents} />
            <a href={eventsHref({ communityId: selectedCommunityId, status: "completed", source: "official", sort: "recent" })} className="inline-flex font-semibold underline underline-offset-4">Review past meetings and minutes</a>
          </div>
        </details>
      </section>

      {proposals.length && selectedMeetingCategory === "all" ? (
        <section className="rounded-[1.75rem] border border-orange-200 bg-orange-50/80 p-6 shadow-card backdrop-blur">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-700">Civic event proposals</p>
            <h2 className="mt-2 text-2xl font-semibold text-ink">Pending higher-trust events</h2>
            <p className="mt-2 text-sm text-slate-600">
              Citizen-proposed civic events need {MIN_PROPOSAL_SUPPORTERS} supporters or a trusted citizen approval before going live.
            </p>
          </div>
          <div className="mt-5 grid gap-4">
            {proposals.slice(0, 4).map((proposal) => {
              const viewerSupported = proposal.supporterUserIds.includes(user.id);
              return (
                <article key={proposal.id} className="rounded-[1.5rem] border border-orange-200 bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-orange-800">Proposal</span>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{proposal.eventType}</span>
                    <span className="rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-civic-700">
                      {proposal.supporterUserIds.length} supporter{proposal.supporterUserIds.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-semibold text-ink">{proposal.title}</h3>
                  <p className="mt-2 text-sm text-slate-500">
                    {new Date(proposal.startsAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {proposal.jurisdictionName}
                  </p>
                  <p className="mt-3 text-sm leading-6 text-slate-600">{proposal.description}</p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {!guestMode ? (
                      <form action={supportEventProposal}>
                        <input type="hidden" name="proposalId" value={proposal.id} />
                        <input type="hidden" name="returnPath" value={returnPath} />
                        <FormSubmitButton
                          idleLabel={<ActionLabel icon={<ThumbsUpIcon className="h-4 w-4" />}>{viewerSupported ? "Supported" : "Support proposal"}</ActionLabel>}
                          pendingLabel={<ActionLabel icon={<ThumbsUpIcon className="h-4 w-4" />}>Saving...</ActionLabel>}
                          disabled={viewerSupported}
                          className={viewerSupported ? "rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-white" : "rounded-full border border-orange-200 bg-white px-4 py-2 text-sm font-semibold text-orange-700 transition hover:border-orange-300"}
                        />
                      </form>
                    ) : null}
                    {canApproveProposals ? (
                      <form action={approveEventProposal}>
                        <input type="hidden" name="proposalId" value={proposal.id} />
                        <input type="hidden" name="returnPath" value={returnPath} />
                        <FormSubmitButton idleLabel="Approve as trusted citizen" pendingLabel="Approving..." className="rounded-full bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800" />
                      </form>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="dd-panel rounded-[1.75rem] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200">Browse</p>
            <p className="mt-2 text-sm text-slate-400">Find an upcoming date, review a past meeting, or open the host’s calendar.</p>
          </div>
        </div>
        <div className="mt-4 space-y-4">
          <FilterTabs navigation="document" tabs={statusTabs} />
          <details className="rounded-2xl border border-white/10 p-4" open={selectedSource === "community" || selectedType !== "all" || selectedMode !== "all" || (selectedSort !== "official-first" && selectedSort !== "recent")}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-300">More filters: event type, format, and order</summary>
            <div className="mt-4 space-y-4">
              <FilterTabs navigation="document" tabs={sourceTabs} />
              <FilterTabs navigation="document" tabs={typeTabs} />
              <FilterTabs navigation="document" tabs={modeTabs} />
              <FilterTabs navigation="document" tabs={sortTabs} />
            </div>
          </details>
          <form action="/events" className="grid gap-3 rounded-[1.35rem] border border-white/10 bg-white/5 p-4 md:grid-cols-[1fr_1fr_1.5fr_auto]">
            {selectedCommunityId ? <input type="hidden" name="communityId" value={selectedCommunityId} /> : null}
            {selectedMeetingCategory !== "all" ? <input type="hidden" name="meetingCategory" value={selectedMeetingCategory} /> : null}
            {selectedStatus !== "upcoming" ? <input type="hidden" name="status" value={selectedStatus} /> : null}
            {selectedSource !== "all" ? <input type="hidden" name="source" value={selectedSource} /> : null}
            {selectedType !== "all" ? <input type="hidden" name="type" value={selectedType} /> : null}
            {selectedMode !== "all" ? <input type="hidden" name="mode" value={selectedMode} /> : null}
            {selectedSort !== "official-first" || selectedStatus === "completed" ? <input type="hidden" name="sort" value={selectedSort} /> : null}
            <label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              From
              <input type="date" name="dateFrom" defaultValue={selectedDateFrom} className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-sm normal-case tracking-normal text-slate-100" />
            </label>
            <label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              To
              <input type="date" name="dateTo" defaultValue={selectedDateTo} className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-sm normal-case tracking-normal text-slate-100" />
            </label>
            <label className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              Meeting, committee, agency, official, or issue
              <input name="linkedTo" defaultValue={selectedLinkedTo} placeholder="Example: cannabis, taxation, school board" className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950 px-3 py-2 text-sm normal-case tracking-normal text-slate-100 placeholder:text-slate-500" />
            </label>
            <button className="self-end rounded-full bg-[linear-gradient(135deg,#34d399,#22d3ee)] px-5 py-2.5 text-sm font-semibold text-slate-950">
              Apply
            </button>
          </form>
        </div>
      </section>

      <section className="space-y-6">
        {events.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="text-sm text-slate-400">
              Showing {visibleEvents.length} of {events.length} matching events
            </p>
          </div>
        ) : null}
        {Object.entries(groupedEvents).length ? (
          Object.entries(groupedEvents).map(([dayLabel, dayEvents]) => (
            <section key={dayLabel} className="rounded-[1.75rem] border border-white/70 bg-white/85 p-6 shadow-card backdrop-blur">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-civic-700">{selectedStatus === "completed" ? "Archive" : selectedStatus === "sources" ? "Official calendars" : "Events"}</p>
                  <h2 className="mt-2 text-xl font-semibold text-ink">{dayLabel}</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                  {dayEvents.length} event{dayEvents.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-5 grid gap-4">
                {dayEvents.map((event) => (
                  <CivicEventCard key={event.id} event={event} returnPath={returnPath} showQuickRsvp guestMode={guestMode} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <section className="rounded-[1.75rem] border border-white/70 bg-white/85 p-6 text-sm leading-6 text-slate-600 shadow-card backdrop-blur">
            <h2 className="text-lg font-semibold text-ink">{selectedStatus === "upcoming" ? "No upcoming dates match these filters." : "No records match these filters."}</h2>
            <p className="mt-2">
              {selectedMeetingCategory !== "all" ? `No matching records in ${categoryInfo.label.toLowerCase()} are available for this selection. ` : ""}
              A missing listing does not confirm that no meeting is scheduled. Check the host’s calendar for dates and participation details.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href={eventsHref({ communityId: selectedCommunityId, meetingCategory: selectedStatus === "sources" ? "all" : selectedMeetingCategory, status: "sources", source: "official" })} className="rounded-full bg-slate-950 px-4 py-2 font-semibold text-white">{selectedStatus === "sources" ? "All official calendars" : "Find an official calendar"}</a>
              <a href={eventsHref({ communityId: selectedCommunityId, meetingCategory: "all", status: selectedStatus })} className="rounded-full border border-slate-200 px-4 py-2 font-semibold text-slate-700">Browse all categories</a>
            </div>
          </section>
        )}
        {totalPages > 1 ? (
          <div className="rounded-[1.75rem] border border-white/70 bg-white/85 px-6 shadow-card backdrop-blur">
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
