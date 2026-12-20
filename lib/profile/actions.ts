"use server";

import { redirect } from "next/navigation";

import { getCurrentSessionUser } from "@/lib/server/auth-session";
import { DEV_ONLY_AUTH_ENABLED } from "@/lib/auth/constants";
import { getSeedUserById } from "@/lib/auth/mock-users";
import { isGuestUser } from "@/lib/auth/session";
import { getGeographicCommunities, getDefaultCommunityForJurisdiction } from "@/lib/community/communities";
import { prisma } from "@/lib/prisma";
import { getCanonicalIssueTextOrNull } from "@/lib/issues/utils";
import { EXTERNAL_LINK_FIELDS, normalizeExternalLinkUrl } from "@/lib/profile/external-links";
import {
  getOwnerProfileContent,
  parseFavoriteSpots,
  parseGroupTags,
  parseIssueTextarea,
  parseProfileTags,
  updateUserProfileContent,
} from "@/lib/profile/details";
import {
  deleteProfileMedia,
  ProfileMediaUploadError,
  storeProfileMedia,
  validateProfileMediaUpload,
} from "@/lib/profile/media-storage";
import { getVisibilityOverrides, setVisibilityOverrides } from "@/lib/profile/visibility";
import type { AuthUser, PoliticalAffiliation, VoteQuestionScope } from "@/types/domain";

const POLITICAL_AFFILIATION_VALUES: PoliticalAffiliation[] = ["Democrat", "Republican", "Independent", "Other", "Prefer not to say"];

function dedupeStructuredValues(values: ReturnType<typeof parseIssueTextarea>, limit: number) {
  const seen = new Set<string>();

  return values.filter((value) => {
    const key = value.value.trim().toLowerCase();

    if (!key || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  }).slice(0, limit);
}

function dedupeCanonicalIssueValues(values: ReturnType<typeof parseIssueTextarea>, limit: number) {
  const seen = new Set<string>();

  return values
    .flatMap((value) => {
      const canonical = getCanonicalIssueTextOrNull(value.value);

      if (!canonical) {
        return [];
      }

      return [{ value: canonical, isCustom: false }];
    })
    .filter((value) => {
      const key = value.value.trim().toLowerCase();

      if (!key || seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

function dedupeFavoriteSpotsByCategory(values: ReturnType<typeof parseFavoriteSpots>) {
  const byCategory = new Map<string, (typeof values)[number]>();

  for (const value of values) {
    byCategory.set(value.category, value);
  }

  return [...byCategory.values()].slice(0, 7);
}

function dedupeProfileTags(values: ReturnType<typeof parseProfileTags>) {
  const seen = new Set<string>();

  return values
    .filter((tag) => {
      const key = `${tag.category}:${tag.value.trim().toLowerCase()}`;

      if (!tag.value.trim() || seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function parseExternalLinks(formData: FormData) {
  const invalidLabels: string[] = [];
  const links = EXTERNAL_LINK_FIELDS.flatMap((field) => {
    const rawValue = formData.get(field.inputName);

    if (typeof rawValue !== "string" || !rawValue.trim()) {
      return [];
    }

    const normalizedUrl = normalizeExternalLinkUrl(rawValue);

    if (!normalizedUrl) {
      invalidLabels.push(field.label);
      return [];
    }

    return [{ platform: field.platform, url: normalizedUrl }];
  });

  return { links, invalidLabels };
}

function isAppOwnedProfileMediaUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();

  if (trimmed.startsWith("/api/profile-media/")) return true;

  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && url.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function isDemoProfile(user: AuthUser) {
  return DEV_ONLY_AUTH_ENABLED && user.profileUserId === undefined && Boolean(getSeedUserById(user.id));
}

export async function togglePublicCitizenVisibility(formData: FormData) {
  const currentUser = await getCurrentSessionUser();
  if (!currentUser || isGuestUser(currentUser)) redirect("/auth");
  const nextVisible = formData.get("nextVisible");

  if ((nextVisible !== "true" && nextVisible !== "false") ||
      !["citizen", "trustedCitizen", "verified_resident"].includes(currentUser.role)) {
    redirect("/profile");
  }

  if (isDemoProfile(currentUser)) {
    const overrides = await getVisibilityOverrides();
    overrides[currentUser.id] = nextVisible === "true";
    await setVisibilityOverrides(overrides);
    redirect("/profile?visibility=demo");
  }

  // The authenticated account provides its linked User.id. Never substitute
  // the login ID or a browser preference when that link is missing.
  if (!currentUser.profileUserId) redirect("/profile?visibility=unlinked");
  const result = await prisma.user.updateMany({
    where: { id: currentUser.profileUserId, role: { in: ["citizen", "trustedCitizen", "verified_resident"] } },
    data: { isAnonymousPublic: nextVisible !== "true" },
  }).catch(() => null);
  if (result?.count !== 1) redirect("/profile?visibility=failed");

  const overrides = await getVisibilityOverrides();
  if (currentUser.id in overrides || currentUser.profileUserId in overrides) {
    delete overrides[currentUser.id];
    delete overrides[currentUser.profileUserId];
    await setVisibilityOverrides(overrides);
  }

  redirect("/profile?visibility=updated");
}

export async function updateProfileDetails(formData: FormData) {
  const currentUser = await getCurrentSessionUser();
  if (!currentUser || isGuestUser(currentUser)) redirect("/auth");
  if (!currentUser.profileUserId && !isDemoProfile(currentUser)) redirect("/profile?details=unlinked");
  const localIssues = formData.get("localIssues");
  const stateIssues = formData.get("stateIssues");
  const nationalIssues = formData.get("nationalIssues");
  const favoriteSpots = formData.get("favoriteSpots");
  const groupTags = formData.get("groupTags");
  const identityTags = formData.get("identityTags");
  const currentContent = await getOwnerProfileContent(currentUser);
  const parsedLocalIssues = typeof localIssues === "string" ? dedupeCanonicalIssueValues(parseIssueTextarea(localIssues), 3) : currentContent.localIssues;
  const parsedStateIssues = typeof stateIssues === "string" ? dedupeCanonicalIssueValues(parseIssueTextarea(stateIssues), 3) : currentContent.stateIssues;
  const parsedNationalIssues =
    typeof nationalIssues === "string" ? dedupeCanonicalIssueValues(parseIssueTextarea(nationalIssues), 3) : currentContent.nationalIssues;
  const parsedFavoriteSpots =
    typeof favoriteSpots === "string" ? dedupeFavoriteSpotsByCategory(parseFavoriteSpots(favoriteSpots)) : currentContent.favoriteSpots;
  const parsedGroupTags = typeof groupTags === "string" ? dedupeStructuredValues(parseGroupTags(groupTags), 6) : currentContent.groupTags;
  const parsedIdentityTags =
    typeof identityTags === "string" ? dedupeProfileTags(parseProfileTags(identityTags)) : currentContent.identityTags;
  const { links: parsedExternalLinks, invalidLabels } = parseExternalLinks(formData);
  const requestedPrimaryCommunityId =
    typeof formData.get("primaryCommunityId") === "string" ? String(formData.get("primaryCommunityId")).trim() : currentContent.primaryCommunityId;
  const validPrimaryCommunityId =
    getGeographicCommunities().some((community) => community.id === requestedPrimaryCommunityId)
      ? requestedPrimaryCommunityId
      : currentContent.primaryCommunityId || getDefaultCommunityForJurisdiction(currentUser.jurisdictionName).id;
  let profileImageUpload: Awaited<ReturnType<typeof validateProfileMediaUpload>> = null;
  let bannerImageUpload: Awaited<ReturnType<typeof validateProfileMediaUpload>> = null;
  const uploadedProfileImageUrl = formData.get("uploadedProfileImageUrl");
  const uploadedBannerImageUrl = formData.get("uploadedBannerImageUrl");

  try {
    [profileImageUpload, bannerImageUpload] = await Promise.all([
      validateProfileMediaUpload(formData.get("profileImageFile")),
      validateProfileMediaUpload(formData.get("bannerImageFile")),
    ]);
  } catch (error) {
    const code = error instanceof ProfileMediaUploadError ? error.code : "media-storage";
    redirect(`/profile?details=${code}`);
  }

  const removeProfileImage = formData.get("removeProfileImage") === "true";
  const removeBannerImage = formData.get("removeBannerImage") === "true";
  const requestedProfileTheme = formData.get("profileTheme");
  const profileTheme =
    requestedProfileTheme === "bright" || requestedProfileTheme === "daylight"
      ? requestedProfileTheme
      : "classic";
  const storedMediaUrls: string[] = [];
  let nextProfileImageUrl = removeProfileImage
    ? ""
    : isAppOwnedProfileMediaUrl(uploadedProfileImageUrl)
      ? String(uploadedProfileImageUrl).trim()
      : currentContent.profileImageUrl;
  let nextBannerImageUrl = removeBannerImage
    ? ""
    : isAppOwnedProfileMediaUrl(uploadedBannerImageUrl)
      ? String(uploadedBannerImageUrl).trim()
      : currentContent.bannerImageUrl;

  try {
    if (profileImageUpload) {
      nextProfileImageUrl = await storeProfileMedia(currentUser.id, "profile", profileImageUpload);
      storedMediaUrls.push(nextProfileImageUrl);
    }

    if (bannerImageUpload) {
      nextBannerImageUrl = await storeProfileMedia(currentUser.id, "banner", bannerImageUpload);
      storedMediaUrls.push(nextBannerImageUrl);
    }
  } catch (error) {
    await Promise.allSettled(storedMediaUrls.map((url) => deleteProfileMedia(url)));
    const code = error instanceof ProfileMediaUploadError ? error.code : "media-storage";
    redirect(`/profile?details=${code}`);
  }

  await updateUserProfileContent(currentUser.id, {
    profileImageUrl: nextProfileImageUrl,
    bannerImageUrl: nextBannerImageUrl,
    profileTheme,
    primaryCommunityId: validPrimaryCommunityId,
    localIssues: parsedLocalIssues,
    stateIssues: parsedStateIssues,
    nationalIssues: parsedNationalIssues,
    favoriteSpots: parsedFavoriteSpots,
    groupTags: parsedGroupTags,
    background: {
      profession: typeof formData.get("profession") === "string" ? String(formData.get("profession")).trim() : currentContent.background.profession,
      experience: typeof formData.get("experience") === "string" ? String(formData.get("experience")).trim() : currentContent.background.experience,
      professionPublic: formData.get("professionPublic") === "on",
      experiencePublic: formData.get("experiencePublic") === "on",
      politicalAffiliation:
        typeof formData.get("politicalAffiliation") === "string" &&
        POLITICAL_AFFILIATION_VALUES.includes(String(formData.get("politicalAffiliation")).trim() as PoliticalAffiliation)
          ? (String(formData.get("politicalAffiliation")).trim() as PoliticalAffiliation)
          : "",
      politicalAffiliationPublic: formData.get("politicalAffiliationPublic") === "on",
    },
    identityTags: parsedIdentityTags,
    externalLinks: parsedExternalLinks,
    recentVotesPublic: formData.get("recentVotesPublic") === "on",
    bookmarkedScopes: currentContent.bookmarkedScopes,
  });

  await Promise.allSettled([
    nextProfileImageUrl !== currentContent.profileImageUrl
      ? deleteProfileMedia(currentContent.profileImageUrl)
      : Promise.resolve(),
    nextBannerImageUrl !== currentContent.bannerImageUrl
      ? deleteProfileMedia(currentContent.bannerImageUrl)
      : Promise.resolve(),
  ]);

  redirect(invalidLabels.length ? "/profile?details=updated&externalLinks=invalid" : "/profile?details=updated");
}

export async function toggleBookmarkedScope(formData: FormData) {
  const currentUser = await getCurrentSessionUser();
  if (!currentUser) redirect("/auth");
  const scope = formData.get("scope");
  const returnPath = formData.get("returnPath");

  if (typeof scope !== "string" || typeof returnPath !== "string") {
    redirect("/my-community");
  }

  const normalizedScope: VoteQuestionScope = scope === "state" || scope === "national" ? scope : "local";
  const currentContent = await getOwnerProfileContent(currentUser);
  const nextBookmarkedScopes = currentContent.bookmarkedScopes.includes(normalizedScope)
    ? currentContent.bookmarkedScopes.filter((entry) => entry !== normalizedScope)
    : [...currentContent.bookmarkedScopes, normalizedScope];

  await updateUserProfileContent(currentUser.id, {
    profileImageUrl: currentContent.profileImageUrl,
    bannerImageUrl: currentContent.bannerImageUrl,
    profileTheme: currentContent.profileTheme,
    primaryCommunityId: currentContent.primaryCommunityId,
    localIssues: currentContent.localIssues,
    stateIssues: currentContent.stateIssues,
    nationalIssues: currentContent.nationalIssues,
    favoriteSpots: currentContent.favoriteSpots,
    groupTags: currentContent.groupTags,
    background: currentContent.background,
    identityTags: currentContent.identityTags,
    externalLinks: currentContent.externalLinks,
    recentVotesPublic: currentContent.recentVotesPublic,
    bookmarkedScopes: nextBookmarkedScopes,
  });

  redirect(`${returnPath}${returnPath.includes("?") ? "&" : "?"}community=bookmarked`);
}
