import { ArrowRight, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";

import { ExploreResultCard } from "@/components/domain/explore-result-card";
import { RecordsAndDebates } from "@/components/domain/records-and-debates";
import { ExploreSections } from "@/components/domain/explore-sections";
import { PreserveScrollQueryForm } from "@/components/ui/preserve-scroll-query-form";
import { isGuestUser } from "@/lib/auth/session";
import { getBrowsePreviewCategory, type BrowsePreviewBadgeTone, type BrowsePreviewCategory, type BrowsePreviewData, type BrowsePreviewItem } from "@/lib/browse/preview-adapter";
import { getCommunityById, getDefaultCommunityForUser, getGeographicCommunities, getLocalCommunityBundle, getNevadaCommunityKind } from "@/lib/community/communities";
import { LOCAL_SCOPE_LABEL } from "@/lib/community/scope-labels";
import type { FavoriteTargetType } from "@/lib/favorites/types";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getFavoritesForUser } from "@/lib/server/favorites";

type ExploreCategory = BrowsePreviewCategory;

type ExploreSearchParams = {
  communityId?: string;
  q?: string;
  category?: string;
  browseCategory?: string;
  favorites?: string;
  filterParty?: string;
  filterOffice?: string;
  filterLevel?: string;
  filterStatus?: string;
  filterRole?: string;
  filterCredibility?: string;
  filterScope?: string;
  filterSource?: string;
};

type ExplorePageProps = {
  searchParams?: Promise<ExploreSearchParams>;
};

const EXPLORE_CATEGORIES: Array<{ key: ExploreCategory; label: string }> = [
  { key: "communities", label: "Communities" },
  { key: "issues", label: "Issues" },
  { key: "people", label: "People" },
  { key: "candidates", label: "Candidates" },
  { key: "officials", label: "Officials" },
  { key: "petitions", label: "Petitions" },
  { key: "cases", label: "Cases" },
  { key: "events", label: "Events" },
  { key: "elections", label: "Elections" },
  { key: "ads", label: "Ads" },
  { key: "organizations", label: "Public bodies" },
];

type ExploreFilterKey =
  | "party"
  | "office"
  | "level"
  | "status"
  | "role"
  | "credibility"
  | "scope"
  | "source";

type ExploreFilterControl = {
  key: ExploreFilterKey;
  name: keyof ExploreSearchParams;
  label: string;
  options: string[];
};

const FILTERS_BY_CATEGORY: Partial<Record<ExploreCategory, ExploreFilterControl[]>> = {
  communities: [
    { key: "scope", name: "filterScope", label: "Community type", options: ["County", "City", "Community", "State", "Federal"] },
  ],
  people: [
    { key: "role", name: "filterRole", label: "Profile type", options: ["Registered citizen", "Trusted citizen"] },
    { key: "credibility", name: "filterCredibility", label: "Credibility", options: ["Verified", "High", "Still forming"] },
  ],
  candidates: [
    { key: "party", name: "filterParty", label: "Affiliation", options: ["Democratic Party", "Republican Party", "Nonpartisan", "Independent", "Party pending"] },
    { key: "level", name: "filterLevel", label: "Office level", options: ["Federal", "State", "County", "City", "School", "Court", "Other"] },
  ],
  officials: [
    { key: "level", name: "filterLevel", label: "Government level", options: ["Federal", "State", "County", "City", "School", "Court", "Other"] },
  ],
  cases: [
    { key: "status", name: "filterStatus", label: "Review status", options: ["approved", "needs review", "open", "closed"] },
    { key: "source", name: "filterSource", label: "Source type", options: ["Reviewed public case", "Agenda-derived case"] },
  ],
  events: [
    { key: "status", name: "filterStatus", label: "Timing", options: ["upcoming", "completed", "cancelled", "unknown"] },
    { key: "level", name: "filterLevel", label: "Body level", options: ["State", "County", "City", "School", "Court", "Other"] },
  ],
  elections: [
    { key: "scope", name: "filterScope", label: "Election scope", options: ["direct", "inferred", "county", "statewide overlay"] },
  ],
  organizations: [
    { key: "level", name: "filterLevel", label: "Organization level", options: ["Federal", "State", "County", "City", "School", "Court", "Other"] },
  ],
};

function normalizeCategory(value: string | undefined): ExploreCategory {
  return EXPLORE_CATEGORIES.some((entry) => entry.key === value) ? (value as ExploreCategory) : "communities";
}

function resolveCommunityId(communityId: string | undefined, fallbackCommunityId: string) {
  return getCommunityById(communityId)?.id ?? fallbackCommunityId;
}

function getCategoryLabel(category: ExploreCategory) {
  return EXPLORE_CATEGORIES.find((entry) => entry.key === category)?.label ?? "Communities";
}

function getCategoryPlaceholder(category: ExploreCategory) {
  switch (category) {
    case "communities":
      return "Search communities";
    case "people":
      return "Search people";
    case "issues":
      return "Search issues";
    case "candidates":
      return "Search candidates";
    case "officials":
      return "Search officials";
    case "petitions":
      return "Search petitions";
    case "cases":
      return "Search cases";
    case "events":
      return "Search events";
    case "elections":
      return "Search elections";
    case "ads":
      return "Search ads";
    case "organizations":
      return "Search public bodies";
  }
}

function getCategoryDescription(category: ExploreCategory) {
  switch (category) {
    case "communities":
      return "Find cities, counties, and communities across Nevada, along with state and national pages.";
    case "people":
      return "See residents who share their civic work publicly.";
    case "issues":
      return "Browse issue hubs that connect posts, petitions, events, debates, cases, and ballot measures.";
    case "candidates":
      return "Find candidates by name, office level, or affiliation.";
    case "officials":
      return "Find officials by office and jurisdiction.";
    case "petitions":
      return "Find reviewed petitions in your community.";
    case "cases":
      return "Browse legal, civic, ethics, complaint, enforcement, and public accountability cases tied to what is happening.";
    case "events":
      return "Preview upcoming and completed civic meetings, election dates, deadlines, forums, hearings, and rallies.";
    case "elections":
      return "Explore active and upcoming races.";
    case "ads":
      return "Browse political ads by sponsor, source, geography, election, issue, candidate, and truth rating.";
    case "organizations":
      return "Find government bodies and their official meeting sources.";
  }
}

function buildExploreHref({
  communityId,
  category,
  q,
  favorites,
}: {
  communityId: string;
  category: ExploreCategory;
  q?: string;
  favorites?: boolean;
}) {
  const params = new URLSearchParams({
    communityId,
    category,
  });

  if (q?.trim()) {
    params.set("q", q.trim());
  }

  if (favorites) {
    params.set("favorites", "1");
  }

  return `/explore?${params.toString()}`;
}

function renderBadge(label: string, tone: BrowsePreviewBadgeTone = "slate", key?: string) {
  const style = tone === "orange" ? "dd-chip-warning"
    : tone === "emerald" ? "dd-chip-accent"
    : tone === "civic" ? "dd-chip"
    : "bg-[var(--dd-panel-muted)] text-[var(--dd-muted)]";
  return (
    <span key={key} className={style + " max-w-full rounded-full px-2.5 py-1 text-xs font-semibold leading-4 [overflow-wrap:anywhere]"}>
      {label}
    </span>
  );
}

function renderPreviewBadges(item: BrowsePreviewItem) {
  return item.badges?.length ? item.badges.map((badge, index) =>
    renderBadge(badge.label, badge.tone, item.id + "-" + index)) : null;
}

function getActiveFilterValues(params: ExploreSearchParams | undefined, controls: ExploreFilterControl[]) {
  return Object.fromEntries(
    controls.flatMap((control) => {
      const value = params?.[control.name]?.trim();
      return value ? [[control.key, value]] : [];
    }),
  ) as Record<string, string>;
}

function getFilterSummary(controls: ExploreFilterControl[], filters: Record<string, string>) {
  return controls
    .map((control) => filters[control.key])
    .filter(Boolean)
    .join(" · ");
}

function getEventPreviewTimingStatus(items: BrowsePreviewItem[]) {
  if (!items.length) return null;

  const hasUpcoming = items.some((item) =>
    item.badges?.some((badge) => ["upcoming", "scheduled"].includes(badge.label.toLowerCase())),
  );
  const hasCompleted = items.some((item) => item.badges?.some((badge) => badge.label.toLowerCase() === "completed"));

  if (hasUpcoming) {
    return {
      label: "Upcoming imported events shown first",
      tone: "emerald" as BrowsePreviewBadgeTone,
      note: "Event status is refreshed from generated source-backed records.",
    };
  }

  if (hasCompleted) {
    return {
      label: "No upcoming imported events yet",
      tone: "orange" as BrowsePreviewBadgeTone,
      note: "Showing recent completed source-backed events until new upcoming records are imported.",
    };
  }

  return {
    label: "Imported events shown by latest available date",
    tone: "slate" as BrowsePreviewBadgeTone,
    note: "Event status is refreshed from generated source-backed records.",
  };
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const user = await getCurrentUser();
  const signedIn = !isGuestUser(user);
  const rawParams = await searchParams;
  const params: ExploreSearchParams = Object.fromEntries(
    Object.entries(rawParams ?? {}).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value]),
  );
  const defaultCommunity = getDefaultCommunityForUser(user);
  const query = params?.q?.trim() ?? "";
  const activeCategory = normalizeCategory(params.category ?? params.browseCategory);
  const legacyIssueScopeCommunityId =
    activeCategory === "issues" && params?.filterScope === "national"
      ? "united-states"
      : activeCategory === "issues" && params?.filterScope === "state"
        ? "nevada"
        : undefined;
  const defaultBrowseCommunityId = activeCategory === "issues" ? "united-states" :
    signedIn && defaultCommunity.scope === "local" ? defaultCommunity.id : "carson-city";
  const selectedCommunityId = resolveCommunityId(legacyIssueScopeCommunityId ?? params?.communityId, defaultBrowseCommunityId);
  const currentCommunity = getCommunityById(selectedCommunityId) ?? defaultCommunity;
  const currentLocalBundle = getLocalCommunityBundle(currentCommunity.id);
  const filterControls = FILTERS_BY_CATEGORY[activeCategory] ?? [];
  const activeFilters = getActiveFilterValues(params, filterControls);
  const activeFilterSummary = getFilterSummary(filterControls, activeFilters);
  const favoritesOnly = signedIn && activeCategory !== "ads" && params.favorites === "1";
  const locationChoices = [...getGeographicCommunities()].sort((a, b) => a.name.localeCompare(b.name));
  const favoriteRecords = favoritesOnly ? await getFavoritesForUser(user.id) : [];
  const targetTypeForCategory: Partial<Record<ExploreCategory, FavoriteTargetType>> = {
    communities: "community",
    issues: "issue",
    people: "person",
    candidates: "candidate",
    officials: "official",
    petitions: "petition",
    cases: "case",
    events: "event",
    elections: "election",
    organizations: "organization",
  };
  const activeFavoriteTargetType = targetTypeForCategory[activeCategory];

  // Community previews expose broad geographic scopes. Apply the more precise
  // city/county type to all matching communities before limiting the preview.
  const communityKind = activeCategory === "communities" ? activeFilters.scope?.toLowerCase() : undefined;
  const previewLimit = favoritesOnly ? 24 : query || (activeCategory === "issues" && currentCommunity.scope === "national") ? 12 : 8;
  const activePreview = await getBrowsePreviewCategory({
    category: activeCategory,
    communityId: selectedCommunityId,
    query,
    limit: communityKind ? locationChoices.length : previewLimit,
    favoriteIds: favoritesOnly
      ? favoriteRecords.filter((record) => record.targetType === activeFavoriteTargetType).map((record) => record.targetId)
      : undefined,
    viewerUser: user,
    filters: communityKind ? {} : activeFilters,
  }).catch((): BrowsePreviewData => ({
    category: activeCategory, items: [], sourceCount: 0, availableGeneratedCount: 0, lastGeneratedAt: null,
    isSourceBacked: false, usesDemoData: false, fullHref: null, statusLabel: "Limited data",
    emptyReason: "This preview is temporarily unavailable. Try the full directory or check again later.",
  }));
  const directoryParams = new URLSearchParams();
  if (["people", "officials", "organizations", "events"].includes(activeCategory)) {
    directoryParams.set("communityId", selectedCommunityId);
  }
  if (query && ["people", "officials", "organizations", "issues", "candidates", "ads"].includes(activeCategory)) {
    directoryParams.set("q", query);
  }
  const directoryHref = (activePreview.fullHref ?? "/" + activeCategory)
    + (directoryParams.size ? "?" + directoryParams.toString() : "");
  const activeItems = communityKind
    ? activePreview.items.filter((item) => getNevadaCommunityKind(item.id) === communityKind).slice(0, previewLimit)
    : activePreview.items;
  const eventPreviewTimingStatus = activeCategory === "events" ? getEventPreviewTimingStatus(activeItems) : null;
  const isNationalIssueCatalog = activeCategory === "issues" && currentCommunity.scope === "national";

  const activeCategoryLabel = getCategoryLabel(activeCategory);
  const resultsTitle = favoritesOnly
    ? activeCategory === "issues"
      ? "Issues you follow"
      : `${activeCategoryLabel} you saved`
    : query
      ? `${activeCategoryLabel} matching “${query}”`
      : activeCategoryLabel;
  const resultsDescription = favoritesOnly
    ? activeCategory === "issues"
      ? "Issues you support, oppose, are concerned about, or simply want to track."
      : `Your saved ${activeCategoryLabel.toLowerCase()} in one place.`
    : query
      ? `Searching within ${activeCategoryLabel.toLowerCase()}.`
      : activeFilterSummary
        ? `Filtered to ${activeFilterSummary} in and around ${currentCommunity.name}.`
      : activeCategory === "issues"
        ? currentCommunity.scope === "local"
          ? `Showing ${LOCAL_SCOPE_LABEL} issues for ${currentLocalBundle.label}.`
          : `Showing ${currentCommunity.scope} issues for ${currentCommunity.name}.`
      : `Browse ${activeCategoryLabel.toLowerCase()} in and around ${currentCommunity.name}.`;

  const emptyMessage = favoritesOnly
    ? query || activeFilterSummary
      ? "No saved items match this search. Try a different search or clear the filters."
      : activeCategory === "issues" ? "You are not following any issues yet." : `No saved ${activeCategoryLabel.toLowerCase()} yet.`
    : activePreview.emptyReason ?? (communityKind
      ? "No communities of this type match your search. Try another type or clear the filter."
      : query ? `No ${activeCategoryLabel.toLowerCase()} match “${query}” yet.`
        : `No ${activeCategoryLabel.toLowerCase()} are available to preview yet.`);

  return (
    <div className="space-y-6 pb-10 text-[var(--dd-text)]">
      <section>
        <ExploreSections communityId={selectedCommunityId} communityName={currentCommunity.name} signedIn={signedIn} />
      </section>
      <section className="dd-panel p-4 sm:p-5" aria-labelledby="explore-search-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="explore-search-title" className="text-lg font-bold tracking-tight">Search by category</h2>
          {signedIn && activeFavoriteTargetType ? (
            <Link
              href={buildExploreHref({ communityId: selectedCommunityId, category: activeCategory, q: query, favorites: !favoritesOnly })}
              scroll={false}
              className="py-2 text-sm font-semibold text-[var(--dd-blue)] hover:underline"
            >
              {favoritesOnly ? "Back to search" : activeCategory === "issues" ? "Following" : "Saved only"}
            </Link>
          ) : null}
        </div>

        <nav aria-label="Search categories" className="mt-3 flex flex-wrap gap-1.5">
          {EXPLORE_CATEGORIES.map((category) => {
            const href = buildExploreHref({
              communityId: selectedCommunityId,
              category: category.key,
              q: query,
              favorites: category.key !== "ads" && favoritesOnly,
            });

            return (
              <Link
                key={`browse-${category.key}`}
                href={href}
                prefetch={false}
                aria-current={category.key === activeCategory ? "page" : undefined}
                scroll={false}
                className={(category.key === activeCategory ? "dd-button-primary " : "dd-button-secondary ") +
                  "inline-flex items-center px-3 py-1.5 text-sm transition-colors"}
              >
                {category.label}
              </Link>
            );
          })}
        </nav>

        <PreserveScrollQueryForm
          key={[activeCategory, selectedCommunityId, activeFilterSummary, query].join(":")}
          action="/explore"
          className="mt-4 grid gap-3 border-t border-[var(--dd-border)] pt-4"
        >
          <input type="hidden" name="category" value={activeCategory} />
          {favoritesOnly ? <input type="hidden" name="favorites" value="1" /> : null}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
            <label className="col-span-2 min-w-0 md:col-auto">
              <span className="mb-1.5 block text-sm font-semibold">
                {activeCategory === "issues" ? "Show issues for" : "Location"}
              </span>
              <select
                name="communityId"
                defaultValue={selectedCommunityId}
                className="dd-input w-full px-3 py-2 text-base sm:text-sm"
              >
                {locationChoices.map((community) => (
                  <option key={community.id} value={community.id}>
                    {activeCategory === "issues"
                      ? community.scope === "local"
                        ? `${LOCAL_SCOPE_LABEL} — ${getLocalCommunityBundle(community.id).label}`
                        : `${community.scope === "national" ? "National" : "State"} — ${community.name}`
                      : community.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className="mb-1.5 block text-sm font-semibold">Search within {activeCategoryLabel.toLowerCase()}</span>
              <input
                type="search"
                name="q"
                defaultValue={query}
                placeholder={getCategoryPlaceholder(activeCategory)}
                className="dd-input w-full px-3 py-2 text-base sm:text-sm"
              />
            </label>
            <button type="submit" className="dd-button-primary inline-flex items-center gap-2 px-4 text-sm">
              <Search size={16} aria-hidden /> Search
            </button>
          </div>
          {filterControls.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dd-muted)]">
                <SlidersHorizontal size={15} aria-hidden /> Filters
              </span>
              {filterControls.map((control) => (
                <label key={control.key} className="min-w-0 basis-44 grow sm:max-w-64">
                  <span className="sr-only">{control.label}</span>
                  <select
                    name={control.name}
                    defaultValue={params?.[control.name] ?? ""}
                    className="dd-input w-full px-3 py-2 text-base sm:text-sm"
                  >
                    <option value="">{control.label}: All</option>
                    {control.options.map((option) => (
                      <option key={`${control.key}-${option}`} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {activeFilterSummary ? (
                <Link
                  href={buildExploreHref({ communityId: selectedCommunityId, category: activeCategory, q: query, favorites: favoritesOnly })}
                  scroll={false}
                  className="inline-flex min-h-10 items-center px-2 text-sm font-semibold text-[var(--dd-blue)] hover:underline"
                >
                  Clear filters
                </Link>
              ) : null}
            </div>
          ) : null}
        </PreserveScrollQueryForm>
      </section>

      <section aria-labelledby="explore-results-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="explore-results-title" className="text-xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-2xl">
            {resultsTitle}
          </h2>
          {!favoritesOnly ? (
            <Link href={directoryHref} prefetch={false} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg text-sm font-semibold text-[var(--dd-blue)] hover:underline">
              {activeCategory === "organizations" ? "Open organization directory" : "Open " + activeCategoryLabel.toLowerCase()} <ArrowRight size={16} aria-hidden />
            </Link>
          ) : null}
        </div>
        <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">
          {query || favoritesOnly || activeFilterSummary || activeCategory === "issues" ? resultsDescription : getCategoryDescription(activeCategory)}
          {eventPreviewTimingStatus ? " " + eventPreviewTimingStatus.note : ""}
          {activeCategory === "organizations" && (
            <Link href={"/groups?communityId=" + encodeURIComponent(selectedCommunityId)} className="ml-1 font-semibold text-[var(--dd-blue)] hover:underline">
              Join or start a community group
            </Link>
          )}
          {activeCategory === "people" ? (
            <Link href={"/voices?communityId=" + encodeURIComponent(selectedCommunityId)} className="ml-1 font-semibold text-[var(--dd-blue)] hover:underline">
              Find local voices and their public work
            </Link>
          ) : null}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span aria-live="polite" className="text-sm font-medium tabular-nums text-[var(--dd-muted)]">
            {activeItems.length} item{activeItems.length === 1 ? "" : "s"} shown
          </span>
          {renderBadge(
            isNationalIssueCatalog ? "National issue catalog" : activePreview.statusLabel,
            isNationalIssueCatalog ? "civic" : activePreview.isSourceBacked ? "emerald" : "orange",
          )}
          {eventPreviewTimingStatus ? renderBadge(eventPreviewTimingStatus.label, eventPreviewTimingStatus.tone) : null}
          {activePreview.lastGeneratedAt ? renderBadge(`Updated ${new Date(activePreview.lastGeneratedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`) : null}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {activeItems.length ? activeItems.map((item) => (
            <ExploreResultCard
              key={activeCategory + "-" + item.id}
              title={item.title}
              subtitle={item.subtitle}
              description={item.description}
              href={item.href}
              ctaLabel={item.ctaLabel}
              sourceUrl={item.sourceUrl}
              badges={renderPreviewBadges(item)}
              favorite={signedIn ? item.favorite : undefined}
              follow={signedIn ? item.follow : undefined}
              avatar={item.avatar}
            />
          )) : (
            <div className="dd-panel col-span-full p-5 text-sm">
              <p className="text-[var(--dd-muted)]">{emptyMessage}</p>
              {query || activeFilterSummary ? (
                <Link
                  href={buildExploreHref({ communityId: selectedCommunityId, category: activeCategory, favorites: favoritesOnly })}
                  scroll={false}
                  className="mt-1 inline-flex min-h-10 items-center font-semibold text-[var(--dd-blue)] hover:underline"
                >
                  Clear search and filters
                </Link>
              ) : null}
            </div>
          )}
        </div>
      </section>
      <RecordsAndDebates />
      <Link href="/ai" className="dd-tile flex items-center justify-between gap-4 p-5">
        <span>
          <span className="block font-bold">Research with an AI assistant</span>
          <span className="mt-1 block text-sm text-[var(--dd-muted)]">Trace a vote or payment to its source. See examples and connection options.</span>
        </span>
        <ArrowRight aria-hidden className="shrink-0 text-[var(--dd-blue)]" size={19} />
      </Link>
    </div>
  );
}
