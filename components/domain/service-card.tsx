import { Wrench } from "lucide-react";
import Link from "next/link";

import { DirectoryChip, DirectoryTile, directoryLink, directoryMeta } from "@/components/domain/directory-tile";
import type { ServiceSummary } from "@/types/domain";

type ServiceCardProps = {
  service: ServiceSummary;
  compact?: boolean;
};

export function ServiceCard({ service, compact = false }: ServiceCardProps) {
  return (
    <DirectoryTile
      title={service.title}
      subtitle={service.jurisdictionName}
      icon={<span className="dd-icon" aria-hidden><Wrench size={19} /></span>}
      href={service.externalLink}
      external
      label="Open service"
      compact={compact}
      actions={service.responsibleOfficialId ? (
        <Link href={"/officials/" + service.responsibleOfficialId} className={directoryLink}>View official</Link>
      ) : null}
    >
      <div className={directoryMeta}>
        <DirectoryChip>{service.category}</DirectoryChip>
        {service.relatedIssue ? <DirectoryChip>{service.relatedIssue}</DirectoryChip> : null}
      </div>
      <p className="text-[var(--dd-muted)]">{service.description}</p>
      <p className="text-xs font-semibold">Provided by {service.responsibleEntity}</p>
    </DirectoryTile>
  );
}
