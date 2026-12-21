"use client";

import Link from "next/link";
import { Bell, CalendarDays, Users } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function NotificationBell({ activity, children }: { activity:number; children:ReactNode }) {
  const path=usePathname();
  const params=useSearchParams().toString();
  const popup=useRef<HTMLDetailsElement>(null);
  const [count, setCount]=useState(0);
  const [partial, setPartial]=useState(false);
  const [agenda,setAgenda]=useState(0);
  const [overlap,setOverlap]=useState(0);
  const [agendaPartial,setAgendaPartial]=useState(false);
  useEffect(()=>{
    const el=popup.current;
    if (el) el.open=false;
    const controller=new AbortController();
    let working=false;
    async function refresh() {
      if (document.hidden || working) return;
      working=true;
      try {
        const r=await fetch("/api/group-updates",{cache:"no-store",signal:controller.signal});
        const data=await r.json();
        if (!controller.signal.aborted) {
          setCount(Number.isSafeInteger(data.unread) && data.unread>0 ? data.unread : 0);
          setPartial(!r.ok || Boolean(data.partial));
          setAgenda(Number.isSafeInteger(data.agenda)&&data.agenda>0?data.agenda:0);
          setOverlap(Number.isSafeInteger(data.overlap)&&data.overlap>0?data.overlap:0);
          setAgendaPartial(!r.ok || Boolean(data.agendaPartial));
        }
      } catch { if (!controller.signal.aborted) { setPartial(true);setAgendaPartial(true); } }
      finally { working=false; }
    }
    const toggle=()=>{ if (el?.open) void refresh(); };
    const outside=(e:PointerEvent)=>{ if(el?.open && e.target instanceof Node && !el.contains(e.target)) el.open=false; };
    void refresh();
    const timer=window.setInterval(refresh,120000);
    el?.addEventListener("toggle",toggle);
    document.addEventListener("visibilitychange",refresh);
    document.addEventListener("pointerdown",outside);
    return ()=>{
      controller.abort();
      clearInterval(timer);
      el?.removeEventListener("toggle",toggle);
      document.removeEventListener("visibilitychange",refresh);
      document.removeEventListener("pointerdown",outside);
    };
  },[path,params]);
  const total=activity+count+agenda-Math.min(overlap,count,agenda);
  return <details ref={popup} className="relative"
    onKeyDown={e=>{ if(e.key==="Escape" && popup.current?.open) {
      popup.current.open=false; popup.current.querySelector("summary")?.focus();
    } }}
    onClick={e=>{if(e.target instanceof Element && e.target.closest("a") && popup.current) popup.current.open=false;}}>
    <summary className="relative flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border border-[var(--dd-border)] bg-[var(--dd-panel)] text-[var(--dd-secondary)] hover:text-[var(--dd-blue)]">
      <Bell size={18} aria-hidden/>
      <span className="sr-only">Notifications{total ? ", " + total + " unread" : ""}</span>
      {total > 0 && <span aria-hidden className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[var(--dd-panel)] bg-red-700 px-1 text-[10px] font-bold leading-none text-white">
        {total>99 ? "99+" : total}
      </span>}
    </summary>
    <div className="dd-panel absolute right-0 top-[calc(100%+0.75rem)] z-30 max-h-[min(70dvh,34rem)] w-[min(22rem,calc(100vw-4.75rem))] overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between gap-2 text-sm font-bold">
        <p>Notifications</p><Link href="/notifications" prefetch={false} className="text-[var(--dd-blue)] hover:underline">View all</Link>
      </div>
      <Link href="/notifications#issue-updates" prefetch={false} className="dd-panel-muted mb-3 flex items-center gap-3 p-3 text-sm">
        <CalendarDays size={19} aria-hidden className="shrink-0 text-[var(--dd-teal)]"/>
        <span className="flex-1 font-bold">Issue agendas</span>
        <span className="font-semibold text-[var(--dd-blue)]">{agenda ? agenda+" new" : agendaPartial ? "Check coverage" : "Open →"}</span>
      </Link>
      <Link href="/notifications#group-updates" prefetch={false} className="dd-panel-muted mb-3 flex items-center gap-3 p-3 text-sm">
        <Users size={19} aria-hidden className="shrink-0 text-[var(--dd-blue)]"/>
        <span className="flex-1 font-bold">Group updates</span>
        <span className="font-semibold text-[var(--dd-blue)]">{count ? count+" unread" : partial ? "Check inbox" : "Open →"}</span>
      </Link>
      {children}
    </div>
  </details>;
}
