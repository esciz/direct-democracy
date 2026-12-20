import Link from "next/link";
import { ListChecks } from "lucide-react";
import { statementHref, type CivicStatement } from "@/lib/statements/subject";
export function StatementLink({ statement }: { statement?: CivicStatement }) {
  if (!statement) return null;
  return <Link className="inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[var(--dd-blue)] hover:underline" href={statementHref(statement)}>
    <ListChecks size={17} aria-hidden /> Check this statement
  </Link>;
}
