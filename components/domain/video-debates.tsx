"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, ChevronDown, FileText, Link2, MessageCircle, Play, Plus, Video } from "lucide-react";
import { updateVideoRound } from "@/lib/debates/video/actions";
import type { Clip, FeedRound, Side } from "@/lib/debates/video/rounds";
import type { readVideoFeed } from "@/lib/debates/video/store";
import { VideoResponseForm } from "./video-response-form";

type Feed = Awaited<ReturnType<typeof readVideoFeed>>;
type Compose = "start" | "reply" | "continue";
const sides: Side[] = ["a", "b"];
const secondary = "dd-button-secondary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[13px] font-semibold disabled:opacity-60 sm:px-3 sm:text-sm";
const primary = "dd-button-primary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-bold disabled:opacity-60 sm:px-4 sm:text-sm";

function Speaker({ clip, side, label, player, sample, onPlay, onHeard, onEnd, heard }: {
  clip?: Clip; side: Side; label: string; player: RefObject<HTMLVideoElement | null>; sample?: boolean;
  onPlay: () => void; onHeard: () => void; onEnd: () => void; heard: boolean;
}) {
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const color = side === "a" ? "text-[var(--dd-mint)]" : "text-[#ffcc9c]";
  return (
    <div className="min-w-0">
      <div className={"relative aspect-[4/5] overflow-hidden rounded-2xl border bg-[#081930] " + (side === "a" ? "border-teal-300/40" : "border-orange-300/40")}>
        {clip && !failed ? <>
          <video ref={player} className="h-full w-full object-contain" playsInline controls={started}
            src={clip.src} poster={clip.poster} preload={sample ? "none" : "metadata"}
            aria-label={clip.speaker + " · " + label}
            onPlay={() => { onPlay(); setStarted(true); }}
            onTimeUpdate={e => { const el = e.currentTarget; if (!heard && el.played.length === 1 && el.played.end(0) - el.played.start(0) >= el.duration * .9) onHeard(); }}
            onEnded={() => { onHeard(); onEnd(); }}
            onError={() => setFailed(true)} />
          {!started && <button className="group absolute inset-0 flex items-end justify-center bg-gradient-to-t from-slate-950/35 via-transparent to-transparent pb-[14%]"
              aria-label={"Play " + clip.speaker + " · " + label}
              onClick={() => { void player.current?.play().catch(() => setStarted(true)); }}>
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/50 bg-[#0c203de6] text-[#fff] shadow-lg backdrop-blur transition group-hover:scale-110 sm:h-14 sm:w-14">
              <Play size={21} fill="currentColor" className="ml-1" />
            </span>
            {clip.seconds && <span className="absolute right-2 top-2 rounded-full bg-[#0c203de6] px-2 py-1 text-xs font-semibold tabular-nums text-[#fff]">0:{String(clip.seconds).padStart(2, "0")}</span>}
          </button>}
        </> : <div className="flex h-full flex-col items-center justify-center gap-3 p-3 text-center text-sm text-[var(--dd-secondary)]">
          {clip ? <FileText /> : <Video />}
          {clip ? "Playback unavailable. Read the transcript below." : "Waiting for a response"}
        </div>}
      </div>
      <div className="mt-2.5 px-0.5">
        <div className={"flex items-center gap-1.5 text-sm font-bold sm:text-base " + color}>
          <span className="truncate">{clip?.speaker ?? "Open side"}</span>
          {clip && !sample && <BadgeCheck aria-label="Trusted voice at publication" size={16} />}
          {heard && <Check size={15} aria-label="Reviewed" />}
        </div>
        <p className="mt-0.5 break-words text-sm font-medium text-[var(--dd-secondary)]">{label}</p>
      </div>
    </div>
  );
}

function RoundCard({ round, viewer, busy, onSave, open, next, previous, final }: {
  round: FeedRound; viewer: Feed["viewer"]; busy: boolean; onSave: (data: FormData) => Promise<boolean>;
  open: (mode: Compose) => void; next: () => void; previous?: () => void; final: boolean;
}) {
  const a = useRef<HTMLVideoElement>(null);
  const b = useRef<HTMLVideoElement>(null);
  const players = { a, b };
  const [heard, setHeard] = useState({ a: false, b: false });
  const [reading, setReading] = useState(false);
  const [discussion, setDiscussion] = useState(false);
  const [linkStatus, setLinkStatus] = useState("");
  const [personal, setPersonal] = useState<Side>();
  const [saved, setSaved] = useState(true);
  const key = "dd-debate-pick-v1-" + round.id;
  useEffect(() => {
    if (viewer) return;
    try {
      const value = localStorage.getItem(key);
      if (value === "a" || value === "b") setPersonal(value);
    } catch { setSaved(false); }
  }, [key, viewer]);
  const choice = viewer ? round.choice : personal;
  const ready = !!choice || (heard.a && heard.b);
  const complete = round.clips.a && round.clips.b;
  const mine = round.comments.find(c => c.mine);
  const total = round.counts ? round.counts.a + round.counts.b : 0;
  function pick(side: Side) {
    if (viewer) {
      const data = new FormData();
      data.set("action", "pick");
      data.set("side", side);
      void onSave(data);
    } else {
      setPersonal(side);
      try { localStorage.setItem(key, side); } catch { setSaved(false); }
    }
  }
  function pause() { a.current?.pause(); b.current?.pause(); }
  return (
    <article className="dd-panel min-w-0 overflow-hidden">
      <div className="dd-inverse p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="rounded-full bg-[#84ecd31a] px-2.5 py-1 font-bold text-[var(--dd-mint)]">Round {round.number}</span>
            <span className="text-[var(--dd-secondary)]">{round.number === 1 ? "Opening case" : "Rebuttal"}{round.sample && " · AI demo"}</span>
          </p>
          <button className="flex min-h-9 shrink-0 items-center gap-1.5 py-1 text-xs font-semibold text-[var(--dd-mint)] hover:underline" aria-label="Copy round link" onClick={async () => {
            try { await navigator.clipboard.writeText(location.origin + "/debates?round=" + encodeURIComponent(round.id)); setLinkStatus("Copied"); }
            catch { setLinkStatus("Use address bar"); }
          }}><Link2 size={16} />{linkStatus || "Copy link"}</button>
        </div>
        <h2 className="mb-5 mt-2 break-words text-balance font-serif text-2xl font-bold leading-tight tracking-tight text-[#fff] sm:text-[1.9rem]">{round.question}</h2>
        <div className="mx-auto grid max-w-[34rem] grid-cols-2 gap-3 sm:gap-5">
          {sides.map(side => {
            const other = side === "a" ? "b" : "a";
            return <Speaker key={side} clip={round.clips[side]} side={side} label={round.labels[side]} player={players[side]} sample={round.sample}
              heard={heard[side]} onHeard={() => setHeard(prev => ({ ...prev, [side]: true }))}
              onPlay={() => players[other].current?.pause()}
              onEnd={() => { if (!heard[other]) void players[other].current?.play().catch(() => {}); }}
            />;
          })}
        </div>
      </div>
      <div className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button className={secondary} aria-expanded={reading} onClick={() => {
            if (!reading) { pause(); setHeard({ a: !!round.clips.a, b: !!round.clips.b }); }
            setReading(!reading);
          }}><FileText size={16} />{reading ? "Hide text" : complete ? "Read both" : "Read argument"}<ChevronDown size={14} className={reading ? "rotate-180" : ""} /></button>
          <button className={secondary} aria-expanded={discussion} onClick={() => setDiscussion(!discussion)}><MessageCircle size={16} />Comments · {round.comments.length}</button>
        </div>
        {reading && <div className="dd-panel-muted mt-4 space-y-4 p-4 text-sm leading-6">
          {sides.map(side => {
            const clip = round.clips[side];
            return clip && <p key={side} className="break-words"><strong className={side === "a" ? "text-[var(--dd-teal)]" : "text-[var(--dd-amber)]"}>{clip.speaker} </strong> {clip.transcript}
              {clip.source && <a className="ml-2 text-[var(--dd-blue)] underline" href={clip.source} target="_blank" rel="noreferrer nofollow ugc">Source ↗</a>}
              {clip.checkHref && <Link href={clip.checkHref} className="mt-1 block py-1 font-bold text-[var(--dd-blue)] hover:underline">Check this statement</Link>}
            </p>;
          })}
        </div>}
        {discussion && <div className="mt-4 space-y-4 rounded-2xl border border-[var(--dd-border)] p-4 text-sm">
          <h3 className="font-bold">Round {round.number} discussion</h3>
          {round.comments.length === 0 && <p className="text-[var(--dd-muted)]">No comments yet. What did either speaker miss?</p>}
          {round.comments.map(comment => <div key={comment.id}>
            <div className="flex items-center justify-between gap-2">
              <strong>{comment.mine ? "You" : comment.name}</strong>
              {(comment.mine || viewer?.moderator) && <button className="text-xs text-[var(--dd-danger)]" disabled={busy} onClick={() => {
                const data = new FormData(); data.set("action", "remove-comment"); data.set("commentId", comment.id); void onSave(data);
              }}>Remove</button>}
            </div>
            <p className="mt-1 break-words leading-6 text-[var(--dd-secondary)]">{comment.text}</p>
          </div>)}
          {viewer ? <form key={mine?.id || "new"} className="space-y-2" onSubmit={e => {
            e.preventDefault(); const data = new FormData(e.currentTarget); data.set("action", "comment"); void onSave(data);
          }}>
            <label className="block">Public comment as {viewer.name}
              <textarea className="dd-input mt-2 block w-full rounded-xl p-3 text-base" rows={3} required name="comment" maxLength={500} defaultValue={mine?.text} placeholder="Respond to a specific point…" />
            </label>
            <button className={primary} disabled={busy}>{mine ? "Update comment" : "Post comment"}</button>
          </form> : <Link className={secondary} href={"/auth?next=" + encodeURIComponent("/debates?round=" + round.id)}>Sign in to comment</Link>}
        </div>}
        {complete ? <div className="mt-4 border-t border-[var(--dd-border)] pt-4">
          <h3 className="text-base font-bold">{round.isSpeaker ? "Audience picks" : "Who made the stronger case?"}</h3>
          {!round.isSpeaker && <p className="mt-1 text-[13px] leading-5 text-[var(--dd-muted)]" aria-live="polite">
            {!ready ? "Watch or read both responses to choose." : choice ? (viewer ? "Your pick is saved. You can change it." : saved ? "Your pick is saved on this device only." : "Your pick lasts until you leave this round.") : "Judge the argument, even if you disagree with it."}
          </p>}
          <div className="mt-3 grid grid-cols-2 gap-3">
            {sides.map(side => <button key={side} disabled={!ready || busy || round.isSpeaker} onClick={() => pick(side)}
              aria-pressed={choice === side}
              className={"flex min-h-12 min-w-0 items-center justify-center gap-1 break-words disabled:cursor-not-allowed disabled:bg-[var(--dd-panel-muted)] rounded-xl border px-2 py-2 text-sm font-bold " +
                (choice === side ? (side === "a" ? "border-[var(--dd-teal)] bg-[var(--dd-teal-soft)] text-[var(--dd-teal)] ring-1 ring-[var(--dd-teal)]" : "border-[var(--dd-amber)] bg-[var(--dd-amber-soft)] text-[var(--dd-amber)] ring-1 ring-[var(--dd-amber)]")
                  : side === "a" ? "border-[var(--dd-control-border)] text-[var(--dd-teal)] enabled:hover:bg-[var(--dd-teal-soft)]" : "border-[var(--dd-control-border)] text-[var(--dd-amber)] enabled:hover:bg-[var(--dd-amber-soft)]")}>
              {choice === side && <Check size={16} />}<span>{round.clips[side]?.speaker} {round.counts && " · " + round.counts[side]}</span>
            </button>)}
          </div>
          {round.counts && <p className="mt-2 text-center text-xs text-[var(--dd-muted)]">{total} audience {total === 1 ? "pick" : "picks"} this round</p>}
        </div> : <p className="mt-4 text-sm text-[var(--dd-muted)]">Judging opens when both speakers have responded.</p>}
        {(round.reply || round.canContinue) && <button className={primary + " mt-4"} onClick={() => { pause(); open(round.reply ? "reply" : "continue"); }}>
          <Video size={17} /> {round.reply ? "Respond for “" + round.labels[round.reply] + "”" : "Record a rebuttal"}
        </button>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button disabled={!previous || busy} onClick={previous} className={secondary}><ArrowLeft size={16} />Previous</button>
          <button disabled={busy} onClick={next} className={primary}>{final ? "Back to first" : "Next round"}<ArrowRight size={16} /></button>
        </div>
      </div>
    </article>
  );
}

export function VideoDebates({ feed, initialRound, initialTopic }: {
  feed: Feed; initialRound?: string; initialTopic?: { question: string; a: string; b: string };
}) {
  const [rounds, setRounds] = useState(feed.rounds);
  const [selected, setSelected] = useState(initialRound);
  const [form, setForm] = useState<Compose | null>(initialTopic && feed.viewer?.trusted ? "start" : null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const start = useRef<HTMLDivElement>(null);
  const index = Math.max(0, rounds.findIndex(r => r.id === selected));
  const round = rounds[index];
  const viewer = feed.viewer;
  useEffect(() => {
    const pop = () => {
      setSelected(new URL(location.href).searchParams.get("round") || undefined);
      setForm(null); setError("");
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  function top() {
    start.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function show(id: string) {
    setForm(null);
    setSelected(id);
    setError("");
    history.pushState(null, "", "/debates?round=" + encodeURIComponent(id));
    top();
  }
  async function save(data: FormData) {
    if (busy) return false;
    data.set("roundId", round.id);
    setBusy(true); setError("");
    try {
      const result = await updateVideoRound(data);
      if (!result.ok) { setError(result.error); return false; }
      setRounds(result.rounds);
      if (form) show(result.roundId);
      return true;
    } catch {
      setError("Couldn’t reach the debate. Check your connection and try again.");
      return false;
    } finally { setBusy(false); }
  }
  return (
    <div ref={start} className="scroll-mt-3">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="dd-icon"><Video size={21} aria-hidden /></span>
          <div>
            <h1 className="dd-title">Video debates</h1>
            <p className="mt-1 text-sm text-[var(--dd-muted)]">Hear both sides. Pick the stronger argument each round.</p>
          </div>
        </div>
        {!viewer?.trusted && <Link href="/voices#service" className={secondary}>How to post a video <ArrowRight size={16} aria-hidden /></Link>}
        {viewer?.trusted && !form && <button disabled={busy} className={primary} onClick={() => { setForm("start"); setError(""); top(); }}><Plus size={18} />Start video debate</button>}
      </div>
      {!feed.available && <p className="mb-4 text-sm text-[var(--dd-amber)]">Community rounds are temporarily unavailable. You can still try the examples.</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-7">
        <div className="min-w-0">
          {form && viewer?.trusted ? <VideoResponseForm key={form} mode={form} name={viewer.name} busy={busy} onSave={save} close={() => { setForm(null); setError(""); }}
            topic={form === "start" ? initialTopic ?? { question: "", a: "", b: "" } : { question: round.question, ...round.labels }} />
            : <RoundCard key={round.id} round={round} viewer={viewer} busy={busy} onSave={save}
                open={mode => { setForm(mode); top(); }} previous={index > 0 ? () => show(rounds[index - 1].id) : undefined}
                next={() => show(rounds[(index + 1) % rounds.length].id)} final={index === rounds.length - 1} />}
          {error && <p role="alert" className="my-3 rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm text-[var(--dd-amber)]">{error}</p>}
        </div>
        <aside className="min-w-0 space-y-4">
          <section className="dd-panel overflow-hidden rounded-3xl">
            <div className="flex items-center justify-between p-4">
              <h2 className="text-lg font-bold">Round queue</h2>
              <span className="text-sm tabular-nums text-[var(--dd-muted)]">{index + 1} of {rounds.length}</span>
            </div>
            <div className="max-h-[29rem] overflow-y-auto">
              {rounds.map((item,i) => <button key={item.id} disabled={busy || !!form} onClick={() => show(item.id)} aria-current={i === index ? "step" : undefined}
                className={"flex w-full items-start gap-3 border-t border-[var(--dd-border)] p-4 text-left hover:bg-[var(--dd-blue-soft)] focus-visible:-outline-offset-2 " + (index === i && !form ? "bg-[var(--dd-blue-soft)]" : "")}>
                <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold " + (index === i && !form ? "bg-[var(--dd-action)] text-[#fff]" : "bg-[var(--dd-panel-muted)] text-[var(--dd-muted)]")}>
                  {index === i && !form ? <Play size={14} fill="currentColor" /> : item.choice ? <Check size={16} /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block break-words text-sm font-semibold leading-5">{item.question}</span>
                  <span className="mt-1 block text-xs text-[var(--dd-muted)]">Round {item.number} · {item.number === 1 ? "Openings" : "Rebuttals"}{item.sample ? " · AI demo" : !item.clips.a || !item.clips.b ? " · Awaiting reply" : ""}</span>
                </span>
              </button>)}
            </div>
          </section>
          <div className="dd-tile p-5 text-sm leading-6 text-[var(--dd-muted)]">
            <p className="flex items-center gap-2 font-bold text-[var(--dd-text)]"><BadgeCheck size={18} className="text-[var(--dd-teal)]" />Who can take the mic?</p>
            <p className="mt-1">Trusted voices can publish video arguments. Sign in to comment or score a round.</p>
            <p className="mt-3">Leo and Maya are fictional speakers with synthetic voices. Guest picks stay on this device. Round scores are separate from civic votes.</p>
            <Link href="/voting" className="mt-3 inline-flex min-h-10 items-center gap-2 font-semibold text-[var(--dd-blue)] hover:underline">Vote on civic questions <ArrowRight size={15} /></Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
