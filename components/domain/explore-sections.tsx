"use client";

import { ArrowUpRight, CalendarDays, GraduationCap, Landmark, LayoutGrid, MessagesSquare, Users, Wrench, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

type Section = { label: string; href: string; keywords?: string };
type Group = { title: string; links: Section[] };

export function ExploreSections({ communityId, signedIn }: { communityId: string; signedIn: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const location = "?communityId=" + encodeURIComponent(communityId);
  const shortcuts = [
    { label: "Accountability", href: "/accountability" + location, icon: Landmark, keywords: "public records annual spending budget money" },
    { label: "Local voices", href: "/voices" + location, icon: Users, keywords: "citizens follow residents" },
    { label: "Meetings", href: "/events" + location + "&source=official&type=official_meeting", icon: CalendarDays, keywords: "agenda calendar hearings" },
    { label: "Debates", href: "/debates", icon: MessagesSquare, keywords: "discussion" },
    { label: "Schools", href: "/schools" + location, icon: GraduationCap, keywords: "education districts" },
    { label: "Services", href: "/services" + location, icon: Wrench, keywords: "government resources" },
  ];
  const [accountability, voices, meetings, debates, schools, services] = shortcuts;
  const groups: Group[] = [
    { title: "Community", links: [
      { label: "Local brief", href: "/" + location, keywords: "home" },
      { label: "Community page", href: "/community/" + encodeURIComponent(communityId), keywords: "projects" },
      { label: "My community", href: "/my-community" + location },
      { label: "All communities", href: "/communities", keywords: "locations cities counties" },
      schools,
      services,
      { label: "Organizations", href: "/organizations" + location },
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
      { label: "Civic feed", href: "/feed", keywords: "news" },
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
        <h1 className="text-3xl font-semibold tracking-tight text-slate-50">Explore</h1>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
          className="dd-button-primary inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
        >
          <LayoutGrid size={17} aria-hidden /> All sections
        </button>
      </div>
      <nav aria-label="Featured sections" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {shortcuts.map(({ label, href, icon: Icon }) => (
          <Link key={href} href={href} prefetch={false} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-1.5 text-center text-xs font-semibold text-cyan-100 hover:bg-cyan-400/20 sm:text-sm">
            <Icon size={16} className="hidden shrink-0 min-[380px]:block" aria-hidden /> {label}
          </Link>
        ))}
      </nav>
      <dialog
        ref={dialog}
        aria-labelledby="explore-sections-title"
        className="m-auto max-h-[86dvh] w-[94vw] max-w-5xl overflow-hidden rounded-3xl border border-white/15 bg-[var(--dd-panel-strong)] p-0 text-slate-50 shadow-2xl backdrop:bg-slate-950/70"
        onClose={() => setQuery("")}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      >
        <div className="flex max-h-[85dvh] flex-col">
          <div className="shrink-0 border-b border-white/10 p-4 sm:px-6">
            <div className="flex items-center justify-between gap-2">
              <h2 id="explore-sections-title" className="text-xl font-semibold">All sections</h2>
              <button type="button" aria-label="Close sections" className="grid size-11 place-items-center rounded-full hover:bg-white/10" onClick={() => dialog.current?.close()}>
                <X size={20} aria-hidden />
              </button>
            </div>
            <input
              type="search"
              aria-label="Find a section"
              placeholder="Find a section"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="dd-input mt-2 min-h-11 w-full rounded-xl px-3 text-base"
            />
          </div>
          <nav aria-label="All sections" className="grid min-h-0 gap-5 overflow-y-auto overscroll-contain p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
            {matches.length ? matches.map(({ title, links }) => (
              <section key={title}>
                <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-cyan-200">{title}</h3>
                {links.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    prefetch={false}
                    onClick={() => dialog.current?.close()}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm font-medium text-slate-100 hover:bg-cyan-400/10"
                  >
                    {label} <ArrowUpRight size={15} className="shrink-0 text-slate-400" aria-hidden />
                  </Link>
                ))}
              </section>
            )) : <p role="status" className="col-span-full text-sm text-slate-300">No sections match. Try a shorter phrase or clear the search.</p>}
          </nav>
        </div>
      </dialog>
    </>
  );
}
