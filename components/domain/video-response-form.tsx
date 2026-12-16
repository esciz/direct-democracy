"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Square, X } from "lucide-react";
import { maxVideoBytes } from "@/lib/debates/video/rounds";

const input = "dd-input block w-full rounded-xl px-3 py-2.5 mt-1 text-base font-normal";
type Props = {
  mode: "start" | "reply" | "continue";
  topic: { question: string; a: string; b: string };
  name: string;
  busy: boolean;
  onSave: (data: FormData) => Promise<boolean>;
  close: () => void;
};

export function VideoResponseForm({ mode, topic, name, busy, onSave, close }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const upload = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) { setUrl(""); return; }
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);

  useEffect(() => () => {
    if (recorder.current) recorder.current.onstop = null;
    stream.current?.getTracks().forEach(t => t.stop());
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds(s => s + 1), 1000);
    const limit = window.setTimeout(() => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    }, 30000);
    return () => { clearInterval(timer); clearTimeout(limit); };
  }, [recording]);

  function preview(next: File | null) {
    if (next && next.size > maxVideoBytes) {
      setError("This file is over 4 MB. Try a shorter clip or use Record here.");
      setFile(null);
    } else {
      setError("");
      setFile(next);
    }
  }

  async function record() {
    setError("");
    try {
      const type = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
      if (!type) throw new Error();
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 640 } }, audio: true });
      if (!video.current) { media.getTracks().forEach(t => t.stop()); return; }
      stream.current = media;
      const capture = new MediaRecorder(media, { mimeType: type, videoBitsPerSecond: 730000, audioBitsPerSecond: 64000 });
      recorder.current = capture;
      const chunks: Blob[] = [];
      capture.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      capture.onstop = () => {
        media.getTracks().forEach(t => t.stop());
        if (video.current) video.current.srcObject = null;
        setRecording(false);
        preview(new File(chunks, "response." + (type.includes("mp4") ? "mp4" : "webm"), { type: type.split(";")[0] }));
      };
      if (upload.current) upload.current.value = "";
      setFile(null);
      setSeconds(0);
      video.current.srcObject = media;
      video.current.muted = true;
      await video.current.play();
      capture.start();
      setRecording(true);
    } catch {
      stream.current?.getTracks().forEach(t => t.stop());
      if (video.current) video.current.srcObject = null;
      setRecording(false);
      setError("Couldn’t start recording. Check camera and microphone access or choose a file.");
    }
  }

  async function save(form: HTMLFormElement) {
    if (!file || recording || !url || video.current?.error) return setError("Choose a playable clip before publishing.");
    const data = new FormData(form);
    data.set("action", mode);
    data.set("video", file);
    if (await onSave(data)) close();
  }

  return (
    <form className="dd-panel space-y-4 rounded-3xl p-5" onSubmit={e => { e.preventDefault(); void save(e.currentTarget); }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{mode === "start" ? "Start a video debate" : mode === "continue" ? "Open the next round" : "Answer this argument"}</h2>
        <button type="button" disabled={busy} onClick={close} className="p-2" aria-label="Close video form"><X size={20} /></button>
      </div>
      {mode === "start" ? <>
        <label className="block text-sm font-semibold">Debate question<input className={input} required minLength={8} maxLength={140} name="question" defaultValue={topic.question} placeholder="What should your community decide?" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Your position<input className={input} required minLength={2} maxLength={48} name="position" defaultValue={topic.a} /></label>
          <label className="text-sm font-semibold">Opposing position<input className={input} required minLength={2} maxLength={48} name="counterpoint" defaultValue={topic.b} /></label>
        </div>
      </> : <p>{topic.question}</p>}
      <div className="space-y-3 rounded-2xl border border-white/10 p-4">
        <video ref={video} playsInline controls={!recording} muted={recording} src={url || undefined}
          className={recording || url ? "mx-auto max-h-72 w-full rounded-xl bg-black" : "hidden"}
          onError={() => { if (url) setError("This clip could not play. Please use MP4 or WebM."); }} />
        <div className="flex flex-wrap items-center gap-3">
          {recording ? <button type="button" className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-4 py-2 text-white" onClick={() => recorder.current?.stop()}>
            <Square size={16} fill="currentColor" /> Stop · {seconds}s / 30s</button>
            : <button type="button" disabled={busy} onClick={record} className="dd-button-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm">
              <Camera size={16} /> Record here
            </button>}
          <input type="file" ref={upload} disabled={busy || recording} aria-label="Choose a response video" accept="video/mp4,video/webm" className="max-w-full text-sm" onChange={e => preview(e.target.files?.[0] ?? null)} />
        </div>
        <p className="text-sm text-slate-400">Record up to 30 seconds or choose an MP4 or WebM up to 4 MB. Preview before publishing.</p>
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      </div>
      <label className="block text-sm font-semibold">Transcript<textarea className={input} required minLength={8} maxLength={1200} name="transcript" rows={3} placeholder="Include the full argument for people reading along." /></label>
      <label className="block text-sm font-semibold">Source link (optional)<input className={input} name="source" type="url" maxLength={500} placeholder="https://" /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" required /> I can share this video publicly as {name}. My face and voice may identify me.</label>
      <button disabled={!file || busy || recording || !!error} className="dd-button-primary rounded-full px-5 py-3 text-sm font-bold disabled:opacity-50">{busy ? "Saving…" : "Publish response"}</button>
    </form>
  );
}
