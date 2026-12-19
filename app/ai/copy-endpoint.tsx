"use client";

import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyEndpoint({ url }: { url: string }) {
  const field = useRef<HTMLElement>(null);
  const [label, setLabel] = useState("Copy URL");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setLabel("Copied");
      window.setTimeout(() => setLabel("Copy URL"), 2500);
    } catch {
      if (field.current) {
        const range = document.createRange();
        range.selectNodeContents(field.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setLabel("Copy selected text");
    }
  }
  return (
    <div className="mt-4 flex min-w-0 flex-wrap gap-2">
      <code ref={field} className="dd-input flex min-w-0 flex-[1_1_20rem] select-all items-center px-3 py-2 text-xs [overflow-wrap:anywhere]">
        {url}
      </code>
      <button onClick={copy} className="dd-button-primary inline-flex items-center gap-2 px-4 text-sm" type="button">
        {label === "Copied" ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}
        <span aria-live="polite">{label}</span>
      </button>
    </div>
  );
}
