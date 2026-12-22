import { Suspense } from "react";
import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { publicFindings } from "@/lib/records/source-inbox";
import { requestHref } from "@/lib/records/request-routes";
import { supplyHref, type SourceTopic } from "@/lib/records/source-topics";

async function ReviewedSources({topic}:{topic:SourceTopic}) {
  // The primary records render independently of the optional review store.
  try {
    const notes = await publicFindings(topic);
    if (!notes.length) return null;
    return <section id="reviewed-corrections" className="dd-panel scroll-mt-24 space-y-3 rounded-2xl p-4 sm:p-5">
      <h3 className="text-lg font-bold">Reviewed corrections and sources</h3>
      <p className="text-sm text-[color:var(--dd-muted)]">These findings supplement the original records. Spending and campaign totals update separately when the data is verified.</p>
      <ol className="divide-y divide-[var(--dd-border)]">
        {notes.map((entry,i)=><li key={i} className="space-y-1 py-3 text-sm leading-6 [overflow-wrap:anywhere]">
          <p><strong>{entry.reference}</strong> · Reviewed {entry.date}</p>
          <p>{entry.note}</p>
          <a href={entry.url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-[color:var(--dd-blue)]">
            View source at {new URL(entry.url).hostname} ↗
          </a>
        </li>)}
      </ol>
    </section>;
  } catch {
    return <p className="text-sm text-[color:var(--dd-muted)]">Community source notes are temporarily unavailable.</p>;
  }
}

export function SourceNotes({topic}:{topic:SourceTopic}) {
  return <>
    <div className="dd-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
      <div>
        <h3 className="font-semibold">See a gap or a discrepancy?</h3>
        <p className="text-sm leading-6 text-[color:var(--dd-muted)]">Anyone can share a public document. We check it before publishing a correction.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" prefetch={false} href={requestHref(topic)}>
          Request records
        </Link>
        <Link className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2 text-sm" prefetch={false} href={supplyHref(topic)}>
          <FilePlus2 size={17} aria-hidden />Share a record
        </Link>
      </div>
    </div>
    <Suspense fallback={null}><ReviewedSources topic={topic}/></Suspense>
  </>;
}
