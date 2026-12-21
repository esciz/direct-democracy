"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { CheckCircle2, Link2 } from "lucide-react";
import { sourceTopics, type SourceTopic } from "@/lib/records/source-topics";
import { offerRecord } from "./actions";

const muted = "text-sm leading-6 text-[color:var(--dd-muted)]";
export function SourceForm({topic, initial}:{topic:SourceTopic; initial:string}) {
  const info = sourceTopics[topic];
  const [state,action,busy]=useActionState(offerRecord,{});
  const [reference,setReference]=useState(initial);
  const [url,setUrl]=useState("");
  const [note,setNote]=useState("");
  if (state.saved) return <div className="space-y-3" role="status">
    <CheckCircle2 className="text-[color:var(--dd-teal)]" size={34} aria-hidden />
    <h2 className="text-xl font-semibold">Saved for review</h2>
    <p>Thank you for helping document this record. Your submission stays private. A reviewer can publish a source and a short explanation after checking the document.</p>
    <Link href={info.href} className="dd-button-primary inline-flex items-center px-4 py-2">Back to {info.name}</Link>
  </div>;
  return <form action={action} className="space-y-5">
    <input type="hidden" name="topic" value={topic}/>
    <input aria-hidden="true" type="text" name="website" hidden tabIndex={-1} autoComplete="off" />
    <label className="block space-y-2">
      <span className="font-semibold">Which record?</span>
      <input className="dd-input block w-full px-3 py-2.5" name="reference" value={reference} onChange={e=>setReference(e.target.value)}
        required minLength={2} maxLength={140} placeholder={info.example}/>
    </label>
    <label className="block space-y-2">
      <span className="font-semibold">Public document link</span>
      <span className="relative block">
        <Link2 size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--dd-muted)]" aria-hidden />
        <input className="dd-input w-full py-2.5 pr-3" style={{paddingLeft:"2.4rem"}} name="url" value={url} onChange={e=>setUrl(e.target.value)}
          type="url" autoComplete="off" inputMode="url" spellCheck={false} required maxLength={1500} placeholder="https://"/>
      </span>
      <span className={"block "+muted}>Use the original agency document if available. It should open without a login.</span>
    </label>
    <label className="block space-y-2">
      <span className="flex items-center justify-between gap-3"><strong>What does it show?</strong><span className={muted}>{note.length}/600</span></span>
      <textarea className="dd-input block min-h-28 w-full resize-y p-3" name="note" value={note} onChange={e=>setNote(e.target.value)}
        required minLength={10} maxLength={600} rows={4} placeholder="Point to the page, line or timestamp that fills the gap or changes the record."/>
    </label>
    <p className={muted}>Your submission goes to a private review queue. Leave out personal contact details, bank information and private links.</p>
    {state.error && <p role="alert" className="text-sm font-semibold text-[color:var(--dd-amber)]">{state.error}</p>}
    <button disabled={busy} type="submit" className="dd-button-primary px-5 py-3 min-h-12 w-full disabled:opacity-60 sm:w-auto">
      {busy?"Saving…":"Submit for review"}
    </button>
  </form>;
}
