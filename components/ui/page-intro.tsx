import type { ReactNode } from "react";
import { getEyebrowIcon } from "@/components/ui/action-icons";

type PageIntroProps = {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  meta?: ReactNode;
  visual?: ReactNode;
};

export function PageIntro({ eyebrow, title, description, actions, meta, visual }: PageIntroProps) {
  const EyebrowIcon = getEyebrowIcon(eyebrow);
  return (
    <header className="dd-page-intro relative z-10">
      <div className="dd-intro-body">
        {eyebrow && eyebrow.toLowerCase() !== title.toLowerCase() &&
          <div className="dd-intro-label dd-kicker"><EyebrowIcon className="size-4" />{eyebrow}</div>}
        <h1 className="dd-title">{title}</h1>
        {description && <p className="dd-intro-description">{description}</p>}
        {meta && <div className="dd-intro-meta">{meta}</div>}
      </div>
      {visual && <div className="dd-intro-visual">{visual}</div>}
      {actions && <div className="dd-intro-actions">{actions}</div>}
    </header>
  );
}
