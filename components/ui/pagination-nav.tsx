import Link from "next/link";

type PaginationNavProps = {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemLabel: string;
  previousHref: string | null;
  nextHref: string | null;
  navigation?: "client" | "document";
};

export function PaginationNav({
  currentPage,
  totalPages,
  totalItems,
  itemLabel,
  previousHref,
  nextHref,
  navigation = "client",
}: PaginationNavProps) {
  if (totalPages <= 1) return null;

  return (
    <nav className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5" aria-label={`${itemLabel} pages`}>
      <p className="text-sm text-slate-600">
        Page {currentPage} of {totalPages} · {totalItems.toLocaleString()} {itemLabel}
      </p>
      <div className="flex items-center gap-2">
        {previousHref ? navigation === "document" ? (
          <a href={previousHref} className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">Previous</a>
        ) : (
          <Link href={previousHref} scroll={false} className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
            Previous
          </Link>
        ) : (
          <span className="dd-panel-muted inline-flex min-h-10 items-center px-4 py-2 text-sm font-medium text-slate-500">Previous</span>
        )}
        {nextHref ? navigation === "document" ? (
          <a href={nextHref} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">Next</a>
        ) : (
          <Link href={nextHref} scroll={false} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">
            Next
          </Link>
        ) : (
          <span className="dd-panel-muted inline-flex min-h-10 items-center px-4 py-2 text-sm font-medium text-slate-500">Next</span>
        )}
      </div>
    </nav>
  );
}
