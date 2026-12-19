import styles from "@/components/domain/profile.module.css";
import { FavoriteSpotsInput } from "@/components/domain/favorite-spots-input";
import { ProfileMediaFields } from "@/components/domain/profile-media-fields";
import { ProfileTagInput } from "@/components/domain/profile-tag-input";
import { ProfileThemeSelector } from "@/components/domain/profile-theme-selector";
import { StructuredOptionInput } from "@/components/domain/structured-option-input";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import {
  Check,
  Link as LinkIcon,
  MapPin,
  Palette,
  Target,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getGeographicCommunities } from "@/lib/community/communities";
import { LOCAL_SCOPE_LABEL } from "@/lib/community/scope-labels";
import { updateProfileDetails } from "@/lib/profile/actions";
import { EXTERNAL_LINK_FIELDS } from "@/lib/profile/external-links";
import { PREDEFINED_GROUP_TAG_OPTIONS, PREDEFINED_ISSUE_OPTIONS } from "@/lib/profile/options";
import type { AuthUser, UserProfileContentSummary } from "@/types/domain";

const POLITICAL_AFFILIATION_OPTIONS = ["Democrat", "Republican", "Independent", "Other", "Prefer not to say"] as const;

type ProfileDetailsFormProps = {
  user: AuthUser;
  content: UserProfileContentSummary;
};

function SectionHeading({
  id,
  icon: Icon,
  iconClassName,
  eyebrow,
  title,
  detail,
}: {
  id: string;
  icon: LucideIcon;
  iconClassName: string;
  eyebrow: string;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconClassName}`} aria-hidden="true">
        <Icon size={18} strokeWidth={1.8} />
      </span>
      <div>
        <p className="dd-kicker">{eyebrow}</p>
        <h3 id={id} className="mt-1.5 text-lg font-semibold text-[color:var(--dd-text)]">
          {title}
        </h3>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-[color:var(--dd-muted)]">{detail}</p>
      </div>
    </div>
  );
}

function VisibilityToggle({ name, defaultChecked }: { name: string; defaultChecked: boolean }) {
  return (
    <label className="mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--dd-muted)] transition hover:border-white/20 hover:text-[color:var(--dd-text)]">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
      <span className="relative h-5 w-9 rounded-full bg-[var(--dd-muted)] transition peer-checked:bg-[var(--dd-action)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--dd-blue)]" aria-hidden="true">
        <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-[#fff] transition" />
      </span>
      Public
    </label>
  );
}

export function ProfileDetailsForm({ user, content }: ProfileDetailsFormProps) {
  const geographicCommunities = getGeographicCommunities();
  const externalLinkValues = new Map((content.externalLinks ?? []).map((link) => [link.platform, link.url] as const));
  const externalLinkCount = content.externalLinks?.length ?? 0;
  const isBright = content.profileTheme === "bright";
  const selectedTheme = content.profileTheme ?? "classic";
  const fieldClass = "dd-input mt-2 min-h-11 w-full px-3 py-2.5 text-base sm:text-sm";
  const checkboxClass = "size-5 shrink-0 rounded accent-[var(--dd-action)]";
  const classicIcon = "dd-icon border-transparent";

  return (
    <section>
      <p className="dd-kicker">Edit profile</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--dd-text)]">Your profile details</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[color:var(--dd-muted)]">
        Choose what to share with neighbors. Review the Public switches before saving.
      </p>

      <form action={updateProfileDetails} className={styles.editor}>
        <div className={styles.save}>
          <div className="px-1">
            <p className="text-sm font-semibold text-[color:var(--dd-text)]">Save your profile</p>
            <p className="mt-0.5 text-xs leading-5 text-[color:var(--dd-muted)]">Save to apply your photos and profile edits.</p>
          </div>
          <FormSubmitButton
            idleLabel={
              <span className="inline-flex items-center gap-2">
                <Check size={17} strokeWidth={2} aria-hidden="true" />
                Save all changes
              </span>
            }
            pendingLabel="Saving changes..."
            className="dd-button-primary inline-flex w-full shrink-0 items-center px-5 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          />
        </div>

        <section aria-labelledby="profile-home-heading" className="border-b border-[color:var(--dd-border)] pb-6">
          <SectionHeading
            id="profile-home-heading"
            icon={MapPin}
            iconClassName={classicIcon}
            eyebrow="Home"
            title="Your primary community"
            detail="This controls the local voting cards, meetings, officials, and issues shown to you."
          />
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.7fr)]">
            <div>
              <label htmlFor="primaryCommunityId" className="text-sm font-semibold text-[color:var(--dd-text)]">
                Community
              </label>
              <select
                id="primaryCommunityId"
                name="primaryCommunityId"
                defaultValue={content.primaryCommunityId}
                className={fieldClass}
              >
                {geographicCommunities.map((community) => (
                  <option key={community.id} value={community.id}>
                    {community.name}
                  </option>
                ))}
              </select>
            </div>
            <p className="border-l-2 border-emerald-300/30 pl-4 text-sm leading-6 text-[color:var(--dd-muted)]">
              Your residence and voter verification remain separate. Changing this preference does not change your verified voting jurisdiction.
            </p>
          </div>
        </section>

        <fieldset className="border-b border-[color:var(--dd-border)] pb-6">
          <legend className="sr-only">Profile color</legend>
          <SectionHeading
            id="profile-color-heading"
            icon={Palette}
            iconClassName={classicIcon}
            eyebrow="Color"
            title="Choose your profile and app theme"
            detail="Preview a light or dark theme now. Save to update your profile."
          />
          <ProfileThemeSelector selectedTheme={selectedTheme} />
        </fieldset>

        <ProfileMediaFields
          userName={user.name}
          profileImageUrl={content.profileImageUrl}
          bannerImageUrl={content.bannerImageUrl}
          isBright={isBright}
        />

        <section aria-labelledby="profile-priorities-heading" className="border-b border-[color:var(--dd-border)] pb-6">
          <SectionHeading
            id="profile-priorities-heading"
            icon={Target}
            iconClassName={classicIcon}
            eyebrow="Priorities"
            title="What matters most to you"
            detail="Rank up to three topics at each level to link them to your profile."
          />
          <div className="mt-5 grid gap-x-4 gap-y-6 xl:grid-cols-3">
            <StructuredOptionInput
              label={LOCAL_SCOPE_LABEL}
              inputName="localIssues"
              options={PREDEFINED_ISSUE_OPTIONS.local}
              values={content.localIssues}
              maxItems={3}
              allowCustom={false}
              helpText="Your city and county are shown together throughout the site."
            />
            <StructuredOptionInput
              label="Nevada"
              inputName="stateIssues"
              options={PREDEFINED_ISSUE_OPTIONS.state}
              values={content.stateIssues}
              maxItems={3}
              allowCustom={false}
              helpText="Statewide policy and services."
            />
            <StructuredOptionInput
              label="National"
              inputName="nationalIssues"
              options={PREDEFINED_ISSUE_OPTIONS.national}
              values={content.nationalIssues}
              maxItems={3}
              allowCustom={false}
              helpText="Federal issues and national priorities."
            />
          </div>
        </section>

        <section aria-labelledby="profile-community-heading" className="border-b border-[color:var(--dd-border)] pb-6">
          <SectionHeading
            id="profile-community-heading"
            icon={Users}
            iconClassName={classicIcon}
            eyebrow="Community"
            title="Places and groups you know"
            detail="Optional context for finding useful local voices and recommendations."
          />
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
            <FavoriteSpotsInput inputName="favoriteSpots" spots={content.favoriteSpots} />
            <StructuredOptionInput
              label="Groups and interests"
              inputName="groupTags"
              options={PREDEFINED_GROUP_TAG_OPTIONS}
              values={content.groupTags}
              maxItems={6}
              customLabel="Other / Custom"
              helpText="Choose a shared tag or write in your own."
            />
          </div>
        </section>

        <section aria-labelledby="profile-about-heading" className="border-b border-[color:var(--dd-border)] pb-6">
          <SectionHeading
            id="profile-about-heading"
            icon={UserRound}
            iconClassName={classicIcon}
            eyebrow="About"
            title="Background and identity"
            detail="Self-reported and optional. These details are never treated as verified credentials."
          />
          <div className="mt-5 grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
            <div>
              <div>
                <label htmlFor="profession" className="text-sm font-semibold text-[color:var(--dd-text)]">
                  Profession
                </label>
                <input
                  id="profession"
                  name="profession"
                  defaultValue={content.background.profession}
                  placeholder="Teacher, student, business owner..."
                  className={fieldClass}
                />
                <VisibilityToggle name="professionPublic" defaultChecked={content.background.professionPublic} />
              </div>

              <div className="mt-5">
                <label htmlFor="experience" className="text-sm font-semibold text-[color:var(--dd-text)]">
                  Experience
                </label>
                <textarea
                  id="experience"
                  name="experience"
                  rows={4}
                  defaultValue={content.background.experience}
                  placeholder="A short note about the perspective you bring."
                  className={`${fieldClass} resize-y`}
                />
                <VisibilityToggle name="experiencePublic" defaultChecked={content.background.experiencePublic} />
              </div>

              <div className="mt-5">
                <label htmlFor="politicalAffiliation" className="text-sm font-semibold text-[color:var(--dd-text)]">
                  Political affiliation
                </label>
                <select
                  id="politicalAffiliation"
                  name="politicalAffiliation"
                  defaultValue={content.background.politicalAffiliation}
                  className={fieldClass}
                >
                  <option value="">Do not include</option>
                  {POLITICAL_AFFILIATION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
                <VisibilityToggle name="politicalAffiliationPublic" defaultChecked={content.background.politicalAffiliationPublic} />
              </div>
            </div>

            <ProfileTagInput inputName="identityTags" tags={content.identityTags} />
          </div>
        </section>

        <details className="group border-b border-[color:var(--dd-border)] pb-6">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
            <span className="flex items-start gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  classicIcon
                }`}
                aria-hidden="true"
              >
                <LinkIcon size={18} strokeWidth={1.8} />
              </span>
              <span>
                <span className="block dd-kicker">Links</span>
                <span className="mt-1.5 block text-lg font-semibold text-[color:var(--dd-text)]">Public links</span>
                <span className="mt-1 block text-sm text-[color:var(--dd-muted)]">
                  {externalLinkCount ? `${externalLinkCount} added` : "Website and social accounts, if useful."}
                </span>
              </span>
            </span>
            <span className="text-sm font-semibold text-[color:var(--dd-blue)] group-open:hidden">Add or edit</span>
            <span className="hidden text-sm font-semibold text-[color:var(--dd-blue)] group-open:inline">Close</span>
          </summary>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {EXTERNAL_LINK_FIELDS.map((field) => (
              <div key={field.platform}>
                <label htmlFor={field.inputName} className="text-sm font-semibold text-[color:var(--dd-text)]">
                  {field.label}
                </label>
                <input
                  id={field.inputName}
                  name={field.inputName}
                  defaultValue={externalLinkValues.get(field.platform) ?? ""}
                  placeholder={field.placeholder}
                  inputMode="url"
                  className={fieldClass}
                />
              </div>
            ))}
          </div>
        </details>

        <div>
          <label className="flex items-start gap-3 text-sm leading-6 text-[color:var(--dd-secondary)]">
            <input
              type="checkbox"
              name="recentVotesPublic"
              defaultChecked={content.recentVotesPublic}
              className={`mt-1 ${checkboxClass}`}
            />
            <span>
              <span className="block font-semibold text-[color:var(--dd-text)]">Show recent votes on my public profile</span>
              <span className="block text-[color:var(--dd-muted)]">You can turn this off at any time.</span>
            </span>
          </label>
        </div>

      </form>
    </section>
  );
}
