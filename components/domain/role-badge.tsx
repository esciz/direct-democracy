import type { UserRole } from "@/types/domain";

import { getRoleLabel } from "@/lib/auth/roles";
import {
  BallotBoxIcon,
  EndorsementSealIcon,
  IssueSparkIcon,
  MessageStreamIcon,
  PulseBoltIcon,
  TrustShieldIcon,
} from "@/components/ui/action-icons";

type RoleBadgeProps = {
  role: UserRole;
};

const roleStyles: Record<UserRole, string> = {
  citizen: "dd-chip",
  trustedCitizen: "dd-chip",
  candidate: "dd-chip-accent",
  official: "dd-chip",
  media: "dd-chip",
  moderator: "dd-chip-warning",
  admin: "bg-violet-50 text-violet-700",
  public_user: "dd-chip",
  verified_resident: "dd-chip",
  platform_admin: "bg-violet-50 text-violet-700",
  government_admin: "dd-chip-accent",
  government_staff: "dd-chip-accent",
  government_observer: "dd-chip",
};

const roleIcons: Record<UserRole, typeof PulseBoltIcon> = {
  citizen: PulseBoltIcon,
  trustedCitizen: TrustShieldIcon,
  candidate: EndorsementSealIcon,
  official: BallotBoxIcon,
  media: MessageStreamIcon,
  moderator: IssueSparkIcon,
  admin: TrustShieldIcon,
  public_user: PulseBoltIcon,
  verified_resident: TrustShieldIcon,
  platform_admin: TrustShieldIcon,
  government_admin: TrustShieldIcon,
  government_staff: IssueSparkIcon,
  government_observer: MessageStreamIcon,
};

export function RoleBadge({ role }: RoleBadgeProps) {
  const Icon = roleIcons[role];

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] ${roleStyles[role]}`}>
      <Icon className="h-3.5 w-3.5" />
      {getRoleLabel(role)}
    </span>
  );
}
