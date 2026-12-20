"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";

export function SharePublicLink({ path, label }: { path: string; label: string }) {
  const [copied, change] = useState(false);
  const [fallback, show] = useState("");
  async function copy() {
    const link = window.location.origin + path;
    try {
      await navigator.clipboard.writeText(link);
      change(true);
      setTimeout(() => change(false), 3000);
    } catch { show(link); }
  }
  return <div className="min-w-0">
    <button type="button" className="dd-button-secondary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm" onClick={copy}>
      {copied ? <Check aria-hidden size={16} /> : <Link2 aria-hidden size={16} />}
      <span aria-live="polite">{copied ? "Link copied" : label}</span>
    </button>
    {fallback && <input className="dd-input mt-2 block w-full px-3 py-2" readOnly onFocus={e => e.target.select()}
      aria-label="Select and copy link" value={fallback} />}
  </div>;
}
