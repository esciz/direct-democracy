// Run with node --import tsx scripts/test-organization-groups.cjs
const assert = require("node:assert/strict");
const Module = require("node:module");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { records } = require("../data/generated/nevada-public-organizations.json");
const { forumDestination } = require("../lib/participation/forum.ts");

const originalLoad = Module._load;
let cookieReads = 0;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/server/auth-session") return {
    getCurrentUser: async () => ({ id: "user_guest_browse", primaryCommunityId: "washoe-county" }),
  };
  if (name === "next/headers") return { cookies() {
    cookieReads++;
    throw new Error("Organization group lookup must not read browser cookies");
  } };
  return originalLoad.call(this, name, ...args);
};

async function main() {
  const { getGroupOrganization, organizationGroupTarget } = require("../lib/organizations/store.ts");
  const { ExploreSections } = require("../components/domain/explore-sections.tsx");
  const { PublicOrganizationCard } = require("../components/domain/public-organization-card.tsx");
  const detail = require("../app/organizations/[orgId]/page.tsx").default;
  const local = records.find(org => org.communityIds.length === 1 && org.communityIds.includes("carson-city"));
  const statewide = records.find(org => org.communityIds.includes("nevada"));
  assert(local && statewide);

  for (const organization of records) {
    const target = organizationGroupTarget(organization);
    assert(target, organization.id);
    assert(organization.communityIds.includes(target.community.id), organization.id);
    assert.equal(forumDestination(target.href), target.href);
    assert.equal((await getGroupOrganization(organization.id, target.community.id))?.id, organization.id);
    for (const id of organization.communityIds) {
      assert.equal(organizationGroupTarget(organization, id)?.community.id, id, organization.id);
    }
    const profile = renderToStaticMarkup(await detail({
      params: Promise.resolve({ orgId: organization.id }),
      searchParams: Promise.resolve({ communityId: "reno" }),
    }));
    const expectedCommunity = organization.communityIds.some(id => id === "nevada" || id === "reno")
      ? "reno" : organization.communityIds[0];
    assert(profile.includes('href="/groups?communityId=' + expectedCommunity + '&amp;organization=' + organization.id + '"'), organization.id);
  }

  assert.equal(organizationGroupTarget(local, "washoe-county").community.id, "carson-city");
  assert.equal(await getGroupOrganization(local.id, "washoe-county"), null);
  assert.equal((await getGroupOrganization(statewide.id, "washoe-county"))?.id, statewide.id);
  assert.equal(await getGroupOrganization(statewide.id, "united-states"), null);
  assert.equal(await getGroupOrganization(statewide.id, "unknown"), null);
  assert.equal(await getGroupOrganization("org_carson_budget_transparency_coalition", "carson-city"), null);
  assert.equal(await getGroupOrganization("unknown", "carson-city"), null);
  assert.equal(organizationGroupTarget({ ...local, communityIds: [] }), null);
  assert.equal(organizationGroupTarget({ ...local, id: "bad&group=spoof" }), null);

  const card = renderToStaticMarkup(createElement(PublicOrganizationCard, { organization: statewide, communityId: "reno" }));
  assert(card.includes('href="/groups?communityId=reno&amp;organization=' + statewide.id + '"'));
  assert(card.includes('href="/organizations/' + statewide.id + '?communityId=reno"'));
  for (const signedIn of [true, false]) {
    const explore = renderToStaticMarkup(createElement(ExploreSections, { communityId: "reno", communityName: "Reno", signedIn }));
    const featured = explore.split("</nav>")[0];
    assert(featured.includes('href="/groups?communityId=reno"'));
    assert(featured.includes('href="/organizations?communityId=reno"'));
    assert.equal(explore.includes('href="/groups?view=mine"'), signedIn);
    assert.equal(explore.includes('href="/notifications#group-updates"'), signedIn);
  }
  assert.equal(cookieReads, 0);
  console.log(`Organization groups passed for ${records.length} profiles, local and statewide links, and signed-in and guest Explore.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { Module._load = originalLoad; });
