"use client";

import Link from "next/link";
import {useState,useTransition} from "react";
import {Copy,Download,LockKeyhole} from "lucide-react";
import {saveCommentDraft} from "@/lib/issue-tracker/comment-actions";
import type {Worksheet} from "@/lib/issue-tracker/comment-draft";

type Props={
  id:string; title:string; login:string; initial:Worksheet|"guest"|"unavailable";
  options:{token:string;label:string;source:string}[];
};
const secondary="dd-button-secondary inline-flex items-center gap-2 justify-center min-h-11 px-3 py-2 text-sm";
const messages={
  saved:"Draft saved privately.",deleted:"Saved draft deleted.",
  changed:"Your sign-in or saved draft changed. Copy these notes before reloading.",
  agenda:"This item is no longer confirmed. Check the agenda or save as general remarks.",
  invalid:"Enter up to 4,000 characters of plain text.",
  unavailable:"Couldn’t confirm the change. Keep a copy and reload to check your saved draft.",
};
export function CommentWorksheet({id,title,initial,options,login}:Props){
  const [saved,setSaved]=useState(typeof initial==="string"?null:initial);
  const [text,setText]=useState(saved?.text??"");
  const [meeting,setMeeting]=useState(saved?.meeting??"");
  const [notice,setNotice]=useState("");
  const [busy,start]=useTransition();
  const [confirm,setConfirm]=useState(false);
  const selected=options.find(o=>o.token===meeting);
  const stale=!!meeting&&!selected;
  const dirty=text!==(saved?.text??"")||meeting!==(saved?.meeting??"");
  const documentText=[title,selected?.label,selected?.source||null,stale?"Agenda item needs review":null,"",text]
    .filter(s=>s!=null).join("\n");
  function change(intent:"save"|"delete"){
    if(!saved||busy)return;
    setConfirm(false);
    start(async()=>{
      try{
        const result=await saveCommentDraft(id,saved.version,intent,text,meeting);
        if("version" in result){
          const next={version:result.version,text:intent==="delete"?"":text,meeting:intent==="delete"?"":meeting};
          setSaved(next);setText(next.text);setMeeting(next.meeting);
        }
        setNotice(messages[result.status]);
      }catch{setNotice(messages.unavailable);}
    });
  }
  function download(){
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([documentText],{type:"text/plain;charset=utf-8"}));
    link.download=id+"-remarks.txt";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  async function copy(){
    try{await navigator.clipboard.writeText(documentText);setNotice("Copied to your clipboard.");}
    catch{setNotice("Select your remarks and copy them manually.");}
  }
  return <div className="space-y-3">
    {!!(options.length||meeting)&&<label className="block text-sm font-bold">Agenda item
      <select className="dd-input mt-2 block w-full min-w-0 max-w-full p-3 text-base font-normal" disabled={busy} value={meeting}
        onChange={e=>{setMeeting(e.target.value);setNotice("");setConfirm(false);}}>
        <option value="">General remarks</option>
        {stale&&<option value={meeting} disabled>Previously selected item needs review</option>}
        {options.map(o=><option key={o.token} value={o.token}>{o.label}</option>)}
      </select>
    </label>}
    {stale&&<p role="alert" className="dd-chip-warning rounded-xl p-3 text-sm">{messages.agenda}</p>}
    <label className="block text-sm font-bold" htmlFor="remarks">Your remarks</label>
    <textarea id="remarks" value={text} disabled={busy} rows={6} maxLength={4000} autoComplete="off" aria-describedby="privacy"
      placeholder="What would you like the board to do? How would that affect you or your neighbors? Which record supports your point?"
      onChange={e=>{setText(e.target.value);setNotice("");setConfirm(false);}}
      className="block w-full rounded-xl border border-[var(--dd-border)] bg-[var(--dd-panel)] p-3 text-base leading-6"/>
    <div className="flex items-start gap-2 text-xs leading-5 text-[var(--dd-muted)]">
      <LockKeyhole className="mt-0.5 shrink-0" size={15} aria-hidden/>
      <p className="grow" id="privacy">{initial==="guest"?<>Copy or download before leaving. <Link className="font-semibold text-[var(--dd-blue)]" href={login}>Sign in</Link> before drafting to save across devices.</>:
        !saved?"Private storage is unavailable. Keep a copy before leaving.":<>Private to your account. {dirty?"Unsaved changes.":saved.text?"Saved.":"Save to return later."}</>} Nothing is posted or sent to officials.</p>
      <span className="shrink-0 tabular-nums">{text.length} / 4000</span>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {saved&&<button type="button" className="dd-button-primary min-h-11 px-4 py-2 text-sm" disabled={busy||!dirty||!text.trim()||stale}
        onClick={()=>change("save")}>Save private draft</button>}
      <button type="button" className={secondary} disabled={!text.trim()} onClick={copy}><Copy size={15} aria-hidden/>Copy</button>
      <button type="button" className={secondary} disabled={!text.trim()} onClick={download}><Download size={15} aria-hidden/>Download</button>
      {saved?.text&&!confirm&&<button type="button" className="min-h-11 px-2 text-sm font-semibold" disabled={busy} onClick={()=>setConfirm(true)}>Delete draft</button>}
    </div>
    {confirm&&<div className="flex flex-wrap items-center gap-3 text-sm"><p>Delete the saved draft and clear this text?</p>
      <button type="button" className={secondary} onClick={()=>change("delete")}>Yes, delete</button>
      <button type="button" className={secondary} onClick={()=>setConfirm(false)}>Cancel</button>
    </div>}
    <p role="status" className="text-sm font-semibold">{busy?"Updating draft…":notice}</p>
  </div>;
}
