"use client";

import { ArrowRight, Building2, CalendarDays, GraduationCap, Landmark, LayoutGrid, MessagesSquare, Search, Users, UsersRound, Wrench, X } from "lucide-react";
import Link from "next/link";
import { regionFor } from "@/lib/news/regions";
import { useRef, useState } from "react";

type Section = { label: string; href: string; keywords?: string };
type Group = { title: string; links: Section[] };

export function ExploreSections({ communityId, communityName, signedIn }: { communityId: string; communityName: string; signedIn: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const location = "?communityId=" + encodeURIComponent(communityId);
  const news=regionFor(communityId);
  const shortcuts = [
    { label: "Groups & organizing", href: "/groups" + location, icon: UsersRound, keywords: "organize create join updates news decisions events votes petitions members" },
    { label: "Organizations", href: "/organizations" + location, icon: Building2, keywords: "orgs directory membership unions associations parties groups" },
    { label: "Accountability", href: "/accountability" + location, icon: Landmark, keywords: "public records annual spending budget money" },
    { label: "Local voices", href: "/voices" + location, icon: Users, keywords: "citizens follow residents" },
    { label: "Meetings", href: "/events" + location + "&source=official&type=official_meeting", icon: CalendarDays, keywords: "agenda calendar hearings" },
    { label: "Debates", href: "/debates" + location, icon: MessagesSquare, keywords: "discussion" },
    { label: "Schools", href: "/schools" + location, icon: GraduationCap, keywords: "education districts" },
    { label: "Services", href: "/services" + location, icon: Wrench, keywords: "government resources" },
  ];
  const [organizing, organizations, accountability, voices, meetings, debates, schools, services] = shortcuts;
  const groups: Group[] = [
    { title: "Community", links: [
      { label: "Local brief", href: "/" + location, keywords: "home" },
      { label: news?news.name+" news":"Local news editions", href: "/news"+location, keywords: "headlines local coverage civic feed "+(news?.sources.map(s=>s.publisher).join(" ")??"") },
      organizing,
      organizations,
      { label: "Community page", href: "/community/" + encodeURIComponent(communityId), keywords: "projects" },
      { label: "My community", href: "/my-community" + location },
      { label: "All communities", href: "/communities", keywords: "locations cities counties" },
      schools,
      services,
      { label: "Events", href: "/events" + location },
      meetings,
      { label: "Official calendars", href: "/events" + location + "&status=sources&source=official" },
    ] },
    { title: "People & public service", links: [
      voices,
      { label: "People", href: "/people" + location, keywords: "citizen profiles" },
      { label: "Who represents me?", href: "/who-represents-me", keywords: "representatives districts lookup" },
      { label: "Officials", href: "/officials" + location, keywords: "officeholders" },
      { label: "Imported Nevada officials", href: "/imported-officials" },
      { label: "Run for office", href: "/run-for-office", keywords: "candidate" },
      { label: "Guide to running for office", href: "/run-for-office/guide", keywords: "candidate filing" },
    ] },
    { title: "Elections", links: [
      { label: "All elections", href: "/elections", keywords: "races" },
      { label: "Candidates", href: "/candidates" },
      { label: "Ballot measures", href: "/ballot-measures", keywords: "initiatives propositions questions" },
      { label: "Local races", href: "/elections/local" },
      { label: "Legislative races", href: "/elections/legislative" },
      { label: "Statewide races", href: "/elections/statewide" },
      { label: "Federal races", href: "/elections/federal" },
      { label: "Political ad repository", href: "/ads", keywords: "ads sponsors advertising" },
    ] },
    { title: "Public records", links: [
      accountability,
      { label: "Request public records", href: "/records/request" + location, keywords: "FOIA police body cam bodycam body camera footage video dashcam reports sheriff minutes emails invoices contracts state local federal" },
      { label: "Money timeline", href: "/accountability?view=timeline&communityId=" + encodeURIComponent(communityId), keywords: "campaign donations votes contracts checks vendors payments" },
      { label: "Campaign funding", href: "/accountability?view=campaigns&communityId=" + encodeURIComponent(communityId), keywords: "finance donations donors money contributions" },
      { label: "Meeting minutes", href: "/records?section=minutes", keywords: "board meetings" },
      { label: "Commission votes", href: "/records?section=motions", keywords: "voting motion roll call" },
      { label: "Funding & contracts", href: "/records?section=trails", keywords: "money spending purchases" },
      { label: "Campaign reports", href: "/records?section=campaigns", keywords: "campaign finance donations money donors funding" },
      { label: "LLC contributions", href: "/records?section=businesses", keywords: "campaign finance companies ownership donations donors" },
      { label: "County invoices", href: "/records?section=invoices", keywords: "spending bills payments purchases" },
      { label: "County grants", href: "/records?section=grants", keywords: "payments spending" },
      { label: "City payments", href: "/records?section=payments", keywords: "spending approvals purchases" },
    ] },
    { title: "Votes & decisions", links: [
      { label: "Voting", href: "/voting", keywords: "vote" },
      { label: "All voting questions", href: "/voting/all", keywords: "vote" },
      { label: "Community pulse", href: "/community-pulse", keywords: "voting results" },
      { label: "Polls", href: "/polls" + location },
      { label: "Government actions", href: "/actions", keywords: "agenda items roll call" },
      { label: "Public decisions", href: "/decisions", keywords: "agenda items" },
      { label: "Cases", href: "/cases", keywords: "legal courts complaints" },
    ] },
    { title: "Discuss & participate", links: [
      { label: "Issues", href: "/issues", keywords: "topics priorities" },
      debates,
      { label: "Petitions", href: "/petitions" },
      { label: "Take action", href: "/take-action" },
      { label: "Civic feed", href: "/feed"+location, keywords: "news" },
      { label: "Posts", href: "/posts", keywords: "perspectives" },
      { label: "Civic Q&A", href: "/answers", keywords: "questions answers" },
    ] },
    { title: "Labs & guides", links: [
      { label: "Challenge my view", href: "/challenge-my-view", keywords: "perspective lab" },
      { label: "Root Striker Lab", href: "/root-striker-lab", keywords: "money in politics" },
      { label: "Money in politics", href: "/infographics/money-in-politics", keywords: "infographics" },
      { label: "The voter awareness gap", href: "/infographics/awareness-gap", keywords: "infographics" },
    ] },
    { title: "Account", links: signedIn ? [
      { label: "My profile", href: "/profile" },
      { label: "My activity", href: "/profile/activity" },
      { label: "My groups", href: "/groups?view=mine", keywords: "organizing memberships" },
      { label: "Group updates", href: "/notifications#group-updates", keywords: "groups news inbox notifications" },
      { label: "My voting history", href: "/voting/history", keywords: "votes" },
      { label: "Verification", href: "/account/verification" },
      { label: "Notifications", href: "/notifications" },
      { label: "Messages", href: "/messages" },
      { label: "Get started", href: "/get-started" },
      { label: "Private beta", href: "/private-beta" },
      { label: "Feedback", href: "/feedback" },
    ] : [{ label: "Sign in or create an account", href: "/auth" }] },
  ];
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = groups.map(({ title, links }) => ({
    title,
    links: links.filter(({ label, keywords }) => {
      const text = [title, label, keywords].join(" ").toLowerCase();
      return terms.every((term) => text.includes(term));
    }),
  })).filter(({ links }) => links.length);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="dd-kicker mb-1">{communityName}</p>
          <h1 className="dd-title">Explore</h1>
        </div>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            dialog.current?.showModal();
            search.current?.focus();
          }}
          className="dd-button-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
        >
          <LayoutGrid size={17} aria-hidden /> All sections
        </button>
      </div>
      <nav aria-label="Featured sections" className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {shortcuts.map(({ label, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="dd-tile group flex min-h-12 items-center justify-center gap-2 px-2 py-2 text-center text-xs font-semibold transition-colors sm:justify-start sm:px-3 sm:text-sm xl:px-2"
          >
            <span className="hidden shrink-0 min-[400px]:inline-flex">
              <span className="dd-icon" aria-hidden><Icon size={19} /></span>
            </span>
            <span className="group-hover:text-[var(--dd-blue)] group-focus-visible:underline">{label}</span>
          </Link>
        ))}
      </nav>
      <dialog
        ref={dialog}
        aria-labelledby="explore-sections-title"
        className="m-auto max-h-[86dvh] w-[94vw] max-w-5xl overflow-hidden rounded-3xl border border-[var(--dd-border)] bg-[var(--dd-panel-strong)] p-0 text-[var(--dd-text)] shadow-2xl backdrop:bg-slate-950/55"
        onClose={() => setQuery("")}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      >
        <div className="flex max-h-[85dvh] flex-col">
          <div className="shrink-0 border-b border-[var(--dd-border)] p-4 sm:px-6">
            <div className="flex items-center justify-between gap-2">
              <h2 id="explore-sections-title" className="text-xl font-semibold">All sections</h2>
              <button type="button" aria-label="Close sections" className="grid size-11 place-items-center rounded-full text-[var(--dd-muted)] hover:bg-[var(--dd-blue-soft)] hover:text-[var(--dd-blue)]" onClick={() => dialog.current?.close()}>
                <X size={20} aria-hidden />
              </button>
            </div>
            <label className="relative mt-2 block">
              <span className="sr-only">Find a section</span>
              <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dd-muted)]" aria-hidden />
              <input
                type="search"
                ref={search}
                placeholder="Find a section"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="dd-input min-h-11 w-full pl-10 pr-3 text-base"
              />
            </label>
          </div>
          <nav aria-label="All sections" className="grid min-h-0 gap-5 overflow-y-auto overscroll-contain p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
            {matches.length ? matches.map(({ title, links }) => (
              <section key={title}>
                <h3 className="dd-kicker mb-1 px-2">{title}</h3>
                {links.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    prefetch={false}
                    onClick={() => dialog.current?.close()}
                    className="group flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm font-medium hover:bg-[var(--dd-blue-soft)] hover:text-[var(--dd-blue)] focus-visible:bg-[var(--dd-blue-soft)]"
                  >
                    {label} <ArrowRight size={15} className="shrink-0 text-[var(--dd-muted)] group-hover:text-[var(--dd-blue)]" aria-hidden />
                  </Link>
                ))}
              </section>
            )) : <p role="status" className="col-span-full text-sm text-[var(--dd-muted)]">No sections match. Try a shorter phrase or clear the search.</p>}
          </nav>
        </div>
      </dialog>
    </>
  );
}
