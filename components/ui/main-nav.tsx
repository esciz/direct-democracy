import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/ui/brand-logo";
import { AccountMenu, CommunityMenu, MobileExplore, NavLinks } from "@/components/ui/nav-links";
import { NotificationMenu } from "@/components/ui/notification-menu";
import { signOutCurrentUser } from "@/lib/auth/actions";
import { getRoleLabel } from "@/lib/auth/roles";
import { isGuestUser } from "@/lib/auth/session";
import { getCurrentSessionUser } from "@/lib/server/auth-session";
import { getDefaultCommunityForUser, getGeographicCommunities } from "@/lib/community/communities";
import styles from "./civic-nav.module.css";

export async function MainNav() {
  const user = await getCurrentSessionUser();
  const member = user && !isGuestUser(user) ? user : null;
  const places = getGeographicCommunities().filter(c=>c.scope === "local")
    .map(({ id, name })=>({ id, name })).sort((a,b)=>a.name.localeCompare(b.name));
  const home = member && getDefaultCommunityForUser(member);
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand} aria-label="Direct Democracy home"><Logo size="sm" /></Link>
        <Suspense><NavLinks /></Suspense>
        <div className={styles.actions}>
          <Suspense><CommunityMenu defaultId={home && home.scope === "local" ? home.id : "carson-city"} places={places} /></Suspense>
          {member && <div className={styles.notifications}><Suspense><NotificationMenu userId={member.id} /></Suspense></div>}
          <Suspense><MobileExplore /></Suspense>
          <AccountMenu signedIn={!!member}>
            {member ? <>
              <p>{member.name} · {getRoleLabel(member.role)}</p>
              <Link href="/private-beta">Beta Hub</Link>
              <Link href="/messages">Messages</Link>
              <Link href="/notifications">Notifications</Link>
              <form action={signOutCurrentUser}><button type="submit">Sign out</button></form>
            </> : <><Link href="/auth">Sign in</Link><Link href="/auth">Create account</Link></>}
          </AccountMenu>
        </div>
      </div>
    </header>
  );
}
