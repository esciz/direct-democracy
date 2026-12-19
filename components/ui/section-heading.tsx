import { getEyebrowIcon } from "@/components/ui/action-icons";

type SectionHeadingProps = {
  eyebrow: string;
  title: string;
  description: string;
};

export function SectionHeading({ eyebrow, title, description }: SectionHeadingProps) {
  const EyebrowIcon = getEyebrowIcon(eyebrow);
  return (
    <div className="dd-section-heading">
      {eyebrow && eyebrow.toLowerCase() !== title.toLowerCase() &&
        <p className="dd-intro-label dd-kicker"><EyebrowIcon className="size-4" />{eyebrow}</p>}
      <h2>{title}</h2>
      {description && <p className="dd-intro-description">{description}</p>}
    </div>
  );
}
