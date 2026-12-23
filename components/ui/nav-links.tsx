"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState, type ReactNode } from "react";
import { regionFor } from "@/lib/news/regions";
import { Activity, ArrowRight, BadgeCheck, Bell, Bookmark, CalendarDays, ChevronDown, Compass, House, LockKeyhole, MapPin, MessagesSquare, Moon, Newspaper, Scale, Sun, UserRound, Users, Vote, X } from "lucide-react";
import { APP_THEME_STORAGE_KEY, applyAppTheme } from "@/lib/ui/app-theme";
import styles from "./civic-nav.module.css";

export const PRIMARY_NAV_ITEMS = [
  { href: "/", label: "Home", icon: House, matches: ["/", "/take-action", "/feed", "/community-pulse", "/voices"] },
  { href: "/explore", label: "Explore", icon: Compass, matches: ["/explore", "/news"] },
  { href: "/events?source=official", label: "Meetings", icon: CalendarDays, matches: ["/events"] },
  { href: "/voting", label: "Vote", icon: Vote, matches: ["/voting", "/vote"] },
  { href: "/debates", label: "Debates", icon: MessagesSquare, matches: ["/debates"] },
  { href: "/groups", label: "Groups", icon: Users, matches: ["/groups", "/organizations"] },
  { href: "/accountability", label: "Accountability", icon: Scale, matches: ["/records", "/accountability", "/credibility"] },
];

function useBrowseCommunity() {
  const params=useSearchParams();
  const location=params.get("communityId");
  const isFeed=usePathname()==="/feed";
  return location || (isFeed ? regionFor(params.get("community"))?.communityId : undefined);
}

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const community = useBrowseCommunity();
  return (
    <nav aria-label={mobile ? "Mobile navigation" : "Primary navigation"} className={mobile ? styles.mobile : styles.primary}>
      {PRIMARY_NAV_ITEMS.filter(item => !mobile || item.href !== "/explore").map(({ href, label, icon: Icon, matches }) => {
        const active = matches.some(path => path === pathname || pathname.startsWith(path + "/"));
        const url = community && ["/", "/events?source=official", "/explore", "/groups", "/debates", "/accountability"].includes(href)
          ? href + (href.includes("?") ? "&" : "?") + "communityId=" + encodeURIComponent(community) : href;
        return <Link key={href} href={url} prefetch={false} className={label === "Vote" ? styles.vote : undefined} aria-current={active ? "page" : undefined}>
          <Icon size={18} aria-hidden />{label}
        </Link>;
      })}
    </nav>
  );
}

export function MobileBottomNav() {
  return <NavLinks mobile />;
}

export function MobileExplore() {
  const community = useBrowseCommunity();
  return (
    <Link href={community ? "/explore?communityId=" + encodeURIComponent(community) : "/explore"}
      aria-current={usePathname() === "/explore" ? "page" : undefined} className={styles.explore}>
      <Compass size={18} aria-hidden />Explore
    </Link>
  );
}

type Place = { id: string; name: string };
export function CommunityMenu({ places, defaultId }: { places: Place[]; defaultId: string }) {
  const selected = useBrowseCommunity();
  const current = places.find(place => place.id === selected) ?? places.find(place => place.id === defaultId) ?? places[0];
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, setId] = useState(current.id);
  return <>
    <button className={styles.location} aria-haspopup="dialog" onClick={() => { setId(current.id); dialog.current?.showModal(); }}>
      <MapPin size={17} aria-hidden /><span>{current.name}</span><ChevronDown size={15} aria-hidden />
    </button>
    <dialog ref={dialog} className={styles.popup} aria-labelledby="areaTitle" onClick={e => { if ((e.target as Element).closest("a")) dialog.current?.close(); }}>
      <div className={styles.top}><h2 id="areaTitle">Choose a community</h2>
        <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={19}/></button>
      </div>
      <label>Your Nevada city or county
        <select id="landing-community" value={id} onChange={e=>setId(e.target.value)}>
          {places.map(place=><option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
      </label>
      <Link href={"/?communityId=" + id}>View local brief and actions</Link>
      {regionFor(id) && <Link href={"/news?communityId="+id}>Read local news</Link>}
      {regionFor(id) && <Link href={"/issues/tracker?communityId="+id}>Track local issues</Link>}
      <Link href={"/events?source=official&communityId=" + id}>Find local meetings</Link>
      <Link href={"/explore?communityId=" + id}>Explore this community</Link>
      <Link href={"/groups?communityId=" + id}>Find groups and organizations</Link>
      <Link href={"/community/" + id}>Community page</Link>
      <Link href="/events?source=official">Browse official meetings</Link>
      <p>Browsing a community leaves your voter eligibility and saved address unchanged.</p>
    </dialog>
  </>;
}

const memberLinks = [
  ["/notifications", "Notifications", Bell],
  ["/groups?view=mine", "My groups", Users],
  ["/notifications#group-updates", "Group alerts", Bell],
  ["/messages", "Messages", MessagesSquare],
  ["/explore?category=communities&favorites=1", "Saved items", Bookmark],
  ["/voting/history", "Voting history", Vote],
  ["/profile/activity", "My activity", Activity],
  ["/profile/updates", "Watchlist", Newspaper],
  ["/account/verification", "Verification", BadgeCheck],
  ["/account/security/change-password", "Password", LockKeyhole],
] as const;

function AccountNewsLink() {
  const id=useBrowseCommunity();
  return <Link href={id?"/news?communityId="+encodeURIComponent(id):"/news"}>Local news</Link>;
}

export function AccountMenu({ children, member }: { children: ReactNode; member: { name: string; role: string } | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const initials = member?.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const close = () => ref.current?.close();
  return <>
    <button aria-label={member ? "Profile and more" : "Sign in, create account or explore"} className={styles.account}
      onClick={()=>ref.current?.showModal()} aria-haspopup="dialog">
      {initials ? <span className={styles.initials} aria-hidden>{initials}</span> : <UserRound size={19} aria-hidden />}
    </button>
    <dialog ref={ref} className={styles.popup + " " + styles.accountMenu} aria-labelledby="accountTitle" onClick={e=>{ if ((e.target as Element).closest("a")) close(); }}>
      <div className={styles.top}>
        <h2 id="accountTitle">{member ? "Your account" : "Explore Direct Democracy"}</h2>
        <button aria-label="Close" onClick={close}><X size={19}/></button>
      </div>
      {member ? <>
        <Link href="/profile" prefetch={false} className={styles.member} aria-label="Profile">
          <div><strong>{member.name}</strong><small>{member.role} · View or edit profile</small></div>
          <ArrowRight size={19} aria-hidden />
        </Link>
        <nav className={styles.shortcuts} aria-label="Personal shortcuts">
          {memberLinks.map(([href,label,Icon]) => (
            <Link key={href} href={href} prefetch={false}><Icon size={16} aria-hidden />{label}</Link>
          ))}
        </nav>
      </> : children}
      <nav className={styles.browse} aria-label="More places">
        <Link href="/explore">Explore all topics</Link>
        <Link href="/take-action">Full action center</Link>
        <Link href="/voices">Local voices</Link>
        <Suspense fallback={<Link href="/news">Local news</Link>}><AccountNewsLink/></Suspense>
        <Link href="/issues/tracker" prefetch={false}>Issue tracker</Link>
        <Link href="/officials">Officials</Link>
        <Link href="/elections">Elections</Link>
        <Link href="/communities">Communities</Link>
        <Link href="/privacy" prefetch={false}>Visit privacy</Link>
        {member ? <>
          <Link href="/my-community">My community</Link>
          <Link href="/feed">My feed</Link>
          <Link href="/private-beta">Beta Hub</Link>
          <Link href="/notifications#notification-preferences">Alert settings</Link>
        </> : <Link href="/profile">Profile</Link>}
      </nav>
      <div className={styles.preferences}>
        <button className={styles.appearance} type="button" onClick={() => {
          const next = document.documentElement.dataset.theme === "dark" ? "civic-light" : "dark";
          applyAppTheme(next);
          try { window.localStorage.setItem(APP_THEME_STORAGE_KEY, next); } catch { /* The current page still updates. */ }
        }}>
          <span className={styles.useNight}><Moon size={17} aria-hidden />Use dark mode</span>
          <span className={styles.useDay}><Sun size={17} aria-hidden />Use light mode</span>
        </button>
        {member ? children : null}
      </div>
    </dialog>
  </>;
}
