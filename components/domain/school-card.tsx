import { GraduationCap } from "lucide-react";

import { DirectoryChip, DirectoryTile, directoryMeta } from "@/components/domain/directory-tile";
import type { SchoolSummary } from "@/types/domain";

type SchoolCardProps = {
  school: SchoolSummary;
  compact?: boolean;
};

export function SchoolCard({ school, compact = false }: SchoolCardProps) {
  return (
    <DirectoryTile
      title={school.name}
      subtitle={school.jurisdictionName}
      icon={<span className="dd-icon" aria-hidden><GraduationCap size={20} /></span>}
      href={"/schools/" + school.id}
      label="View school"
      compact={compact}
    >
      <div className={directoryMeta}>
        <DirectoryChip>{school.district}</DirectoryChip>
        {school.gradeLevels.length ? <DirectoryChip>Grades {school.gradeLevels.join("–")}</DirectoryChip> : null}
      </div>
      {typeof school.enrollment === "number" || typeof school.studentTeacherRatio === "number" ? (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-[var(--dd-muted)]">
          {typeof school.enrollment === "number" ? <span>{school.enrollment.toLocaleString()} students</span> : null}
          {typeof school.studentTeacherRatio === "number" ? <span>{school.studentTeacherRatio.toFixed(1)} students per teacher</span> : null}
        </div>
      ) : null}
    </DirectoryTile>
  );
}
