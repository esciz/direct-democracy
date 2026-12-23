"use client";

import { publicCivicPage } from "@/lib/audience/pages";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const preference = "dd-visit-choice-v1";
const month = 30 * 86400000;
const pacific = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" });
type Choice = "ask" | "off" | "protected" | "unavailable" | "loading" | { token: string; expires: number };

function read(tag: string | null): Choice {
  if ((navigator as Navigator & { globalPrivacyControl?:boolean }).globalPrivacyControl ||
      navigator.doNotTrack === "1" || navigator.webdriver) return "protected";
  try {
    const value = localStorage.getItem(preference);
    if (value === "off") return "off";
    if (value) {
      const entry = JSON.parse(value);
      if (typeof entry?.token === "string" && entry.token.length === 36 &&
          Number.isFinite(entry.expires) && entry.expires > Date.now()) {
        if (tag ? entry.token === tag : !entry.token.startsWith("m-")) return entry;
        return "ask";
      }
      localStorage.removeItem(preference);
    }
    return "ask";
  } catch { return "unavailable"; }
}

function useConsent(tag: string | null) {
  const [choice, set] = useState<Choice>("loading");
  useEffect(() => {
    const refresh = () => set(read(tag));
    const shared = (event: StorageEvent) => { if (!event.key || event.key === preference) refresh(); };
    refresh();
    window.addEventListener("storage", shared);
    window.addEventListener("dd-privacy", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", shared);
      window.removeEventListener("dd-privacy", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [tag]);
  function choose(yes: boolean) {
    try {
      const value = yes ? JSON.stringify({ token: tag ?? crypto.randomUUID(), expires: Date.now() + month }) : "off";
      localStorage.setItem(preference, value);
      window.dispatchEvent(new Event("dd-privacy"));
    } catch { set("unavailable"); }
  }
  return { choice, choose };
}

const button = "dd-button-secondary inline-flex min-h-10 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold";
export function VisitSettings({ tag }: { tag: string | null }) {
  const { choice, choose } = useConsent(tag);
  const on = typeof choice === "object";
  return <div aria-live="polite" data-visit-choice="">
    <p className="font-semibold">{on ? "Visit counts are on for this browser." :
      choice === "loading" ? "Checking this browser…" :
      choice === "protected" ? "Visit counts are blocked by your browser." :
      choice === "unavailable" ? "Browser storage is unavailable. Visit counts are off." :
      "Visit counts are off for this browser."}</p>
    {(on || choice === "ask" || choice === "off") &&
      <button type="button" className={button + " mt-3"} onClick={()=>choose(!on)}>
        {on ? "Stop counting visits" : "Allow visit counts for 30 days"}
      </button>}
  </div>;
}

export function VisitChoice({ tag }: { tag: string | null }) {
  const path = usePathname();
  const {choice, choose} = useConsent(tag);
  const eligible = publicCivicPage(path);
  useEffect(() => {
    if (!eligible || typeof choice !== "object") return;
    let day = "", sent = 0, pending = 0, retry = 0;
    const track = (event: Event) => {
      if (!event.isTrusted || document.visibilityState !== "visible" || Date.now() < retry ||
          !(event.target instanceof Element) || event.target.closest("[data-visit-choice],a[href='/privacy'],input,textarea,[contenteditable]")) return;
      if (event instanceof KeyboardEvent && !["Enter", "PageDown", "ArrowDown", " "].includes(event.key)) return;
      const now = new Date(), today = pacific.format(now);
      if (today !== day) { day = today; sent = pending = 0; }
      const source = (event.type === "click" || (event instanceof MouseEvent && event.type === "auxclick" && event.button === 1)) &&
        event.target.closest("a[data-meeting-source='true']");
      const level = source ? 2 : 1;
      if (Math.max(sent, pending) >= level) return;
      const current = read(tag);
      if (typeof current !== "object" || current.token !== choice.token) return;
      pending = level;
      void fetch("/api/audience", {
        method: "POST", cache: "no-store", keepalive: true, referrerPolicy: "origin",
        credentials: "same-origin", mode:"same-origin",
        headers: { "x-dd-opt-in": "yes", "x-dd-activity": source ? "source" : "active" },
        body: current.token,
      }).then(response => {
        if (response.ok && today === day) sent = Math.max(sent, level);
        else if (!response.ok) retry = Date.now() + 60000;
      }).catch(() => { retry = Date.now() + 60000; })
        .finally(() => { if (pending === level && today === day) pending = 0; });
    };
    const events = ["click", "auxclick", "keydown", "wheel", "touchmove"];
    events.forEach(name=>document.addEventListener(name, track, { capture:true, passive:true }));
    return () => events.forEach(name=>document.removeEventListener(name, track, true));
  }, [choice, tag, eligible]);
  if (!eligible || choice !== "ask") return null;
  return <aside data-visit-choice="" aria-label="Optional visit counts"
    className="border-b border-[var(--dd-border)] bg-[var(--dd-panel-muted)]">
    <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
      <p className="min-w-0 basis-80 grow text-sm leading-5"><strong>Help us measure repeat visits?</strong>{" "}
        Count active days and meeting source clicks for up to 30 days {tag ? "for this signed-in account" : "on this browser"}.
        {" "}<Link href="/privacy" prefetch={false} className="font-semibold underline underline-offset-2">How it works</Link></p>
      <div className="flex gap-2">
        <button type="button" onClick={()=>choose(true)} className={button}>Allow counts</button>
        <button type="button" onClick={()=>choose(false)} className={button}>No thanks</button>
      </div>
    </div>
  </aside>;
}
