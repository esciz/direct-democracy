"use client";

import { useState } from "react";
import type { GroupView } from "@/lib/organizing/updates";
import type { CivicSource } from "@/lib/organizing/sources";
import { organize } from "@/lib/organizing/actions";
import { FormSubmitButton } from "@/components/ui/form-submit-button";

const field = "dd-input mt-1.5 block w-full min-w-0 max-w-full px-3 py-2.5 text-base";
const label = "block min-w-0 text-sm font-semibold";

export function GroupDraft({ group, place, choices, items, draft, revision }: {
  group:string; place:string; choices:[string,string][]; items:CivicSource[]; draft:GroupView["draft"]; revision:string;
}) {
  const [kind,change] = useState<string>(draft?.kind ?? "news");
  const [source,pick] = useState(draft && !draft.stale ? draft.source : "");
  const available = items.filter(item=>item.kind===kind);
  const selected=available.find(item=>item.id===source);
  return <form action={organize} className="mt-4 grid min-w-0 gap-4">
    <input type="hidden" name="communityId" value={place}/><input type="hidden" name="group" value={group}/>
    <input type="hidden" name="revision" value={revision}/><input type="hidden" name="action" value="draft"/>
    <div className="grid min-w-0 gap-3 sm:grid-cols-[1fr_2fr]">
      <label className={label}>Update type
        <select name="kind" className={field} value={kind} onChange={e=>{change(e.target.value);pick("");}}>
          {choices.map(([key,text])=><option key={key} value={key}>{text}</option>)}
        </select>
      </label>
      <label className={label}>Attach a public record or action
        <select className={field} name="source" value={source} onChange={e=>pick(e.target.value)}>
          <option value="">Group update only</option>
          {available.map(item=><option key={item.id} value={item.id}>{item.date} · {item.title}</option>)}
        </select>
      </label>
    </div>
    {selected ? <div className="dd-panel-muted space-y-2 p-4 text-sm leading-6">
      <p className="font-bold">{selected.title}</p>
      <p>{selected.detail}</p>
      <a className="font-semibold text-[var(--dd-blue)] underline" target="_blank" rel="noopener noreferrer" href={selected.href}>Preview attached record ↗</a>
    </div> : <p className="text-sm text-[var(--dd-muted)]">
      {available.length ? "Pick a local item to give members a direct link, or write your own update." : "No matching public links are available right now. You can still write an update."}
    </p>}
    <label className={label}>Headline
      <input className={field} name="title" required minLength={3} maxLength={120} defaultValue={draft?.title} placeholder="What should members know?" />
    </label>
    <label className={label}>Details and next step
      <textarea className={field} name="body" rows={4} required minLength={8} maxLength={1000} defaultValue={draft?.body}
        placeholder="Explain what happened, when to show up or how to help. Include any deadline and time zone."/>
    </label>
    <p className="text-sm leading-6 text-[var(--dd-muted)]">One private draft per group. Saving replaces your draft. Review it before deciding whether to publish to members.</p>
    <FormSubmitButton className="dd-button-primary min-h-11 justify-self-start px-4 py-2 text-sm" idleLabel="Save draft and preview" pendingLabel="Saving…" />
  </form>;
}
