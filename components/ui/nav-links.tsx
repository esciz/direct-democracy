"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown, Compass, House, MapPin, MessagesSquare, Moon, Scale, Sun, UserRound, Vote, X } from "lucide-react";
import { APP_THEME_STORAGE_KEY, applyAppTheme } from "@/lib/ui/app-theme";
import styles from "./civic-nav.module.css";

export const PRIMARY_NAV_ITEMS = [
  { href: "/", label: "Home", icon: House, matches: ["/", "/take-action", "/feed", "/community-pulse", "/voices"] },
  { href: "/explore", label: "Explore", icon: Compass, matches: ["/explore"] },
  { href: "/events?source=official", label: "Meetings", icon: CalendarDays, matches: ["/events"] },
  { href: "/voting", label: "Vote", icon: Vote, matches: ["/voting", "/vote"] },
  { href: "/debates", label: "Debates", icon: MessagesSquare, matches: ["/debates"] },
  { href: "/accountability", label: "Accountability", icon: Scale, matches: ["/records", "/accountability"] },
];

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const community = useSearchParams().get("communityId");
  return (
    <nav aria-label={mobile ? "Mobile navigation" : "Primary navigation"} className={mobile ? styles.mobile : styles.primary}>
      {PRIMARY_NAV_ITEMS.filter(item => !mobile || item.href !== "/explore").map(({ href, label, icon: Icon, matches }) => {
        const active = matches.some(path => path === pathname || pathname.startsWith(path + "/"));
        const url = community && ["/", "/events?source=official", "/explore", "/accountability"].includes(href)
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
  const community = useSearchParams().get("communityId");
  return (
    <Link href={community ? "/explore?communityId=" + encodeURIComponent(community) : "/explore"}
      aria-current={usePathname() === "/explore" ? "page" : undefined} className={styles.explore}>
      <Compass size={18} aria-hidden />Explore
    </Link>
  );
}

type Place = { id: string; name: string };
export function CommunityMenu({ places, defaultId }: { places: Place[]; defaultId: string }) {
  const selected = useSearchParams().get("communityId");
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
      <Link href={"/events?source=official&communityId=" + id}>Find local meetings</Link>
      <Link href={"/explore?communityId=" + id}>Explore this community</Link>
      <Link href={"/community/" + id}>Community page</Link>
      <Link href="/events?source=official">Browse official meetings</Link>
      <p>Browsing a community leaves your voter eligibility and saved address unchanged.</p>
    </dialog>
  </>;
}

export function AccountMenu({ children, signedIn }: { children: ReactNode; signedIn: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  return <>
    <button aria-label={signedIn ? "Profile and more" : "Sign in, create account or explore"} className={styles.account}
      onClick={()=>ref.current?.showModal()} aria-haspopup="dialog"><UserRound size={19} aria-hidden /></button>
    <dialog ref={ref} className={styles.popup} aria-labelledby="accountTitle" onClick={e=>{ if ((e.target as Element).closest("a")) ref.current?.close(); }}>
      <div className={styles.top}><h2 id="accountTitle">Explore Direct Democracy</h2>
        <button aria-label="Close" onClick={()=>ref.current?.close()}><X size={19}/></button>
      </div>
      {children}
      <Link href="/explore">Explore all topics</Link>
      <Link href="/take-action">Full action center</Link>
      <Link href="/voices">Local voices</Link>
      <Link href="/officials">Officials</Link>
      <Link href="/elections">Elections</Link>
      <Link href="/communities">Communities</Link>
      <Link href="/profile">Profile</Link>
      <button className={styles.appearance} type="button" onClick={() => {
        const next = document.documentElement.dataset.theme === "dark" ? "civic-light" : "dark";
        applyAppTheme(next);
        try { window.localStorage.setItem(APP_THEME_STORAGE_KEY, next); } catch { /* The current page still updates. */ }
      }}>
        <span className={styles.useNight}><Moon size={17} aria-hidden />Use dark mode</span>
        <span className={styles.useDay}><Sun size={17} aria-hidden />Use light mode</span>
      </button>
    </dialog>
  </>;
}
