// In-memory authority and storage only. Never touch live sessions, petitions or databases.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { renderToStaticMarkup: html } = require("react-dom/server");
const files = new Map();
let member, account, offline, conflict, legacyReads = 0;
const fail = path => { throw Error(path); };
const mocks = {
  "server-only": {},
  "next/navigation": { redirect: fail, notFound: () => fail("404") },
  "next/cache": { revalidatePath: () => {} },
  "@/lib/participation/member": { participationMember: async () => member },
  "@/lib/identity/durable-accounts": { getDurableIdentityAccountById: async id => id === member.accountId ? account : null },
  "@/lib/participation/storage": {
    readCollection: async (key, empty) => {
      if (offline) fail("read_failed");
      return structuredClone(files.get(key) ?? empty());
    },
    changeCollection: async (key, empty, apply) => {
      const board = structuredClone(files.get(key) ?? empty());
      const result = await apply(board);
      if (conflict) fail("stale");
      files.set(key, board);
      return result;
    },
  },
  "@/lib/server/auth-session": { getCurrentUser: async () => { legacyReads++; return { isVerifiedVoter: false }; } },
  "@/lib/organizations/store": {},
  "@/lib/server/issues": {},
  "@/components/domain/petition-create-form": {},
  "@/components/ui/page-intro": { PageIntro: ({ meta }) => meta },
  "@/lib/petitions/store": { getAllPetitions: async () => [] },
  "@/components/domain/petition-list": { PetitionList: () => null },
};
const load = Module._load;
Module._load = function (name, ...args) {
  return Object.hasOwn(mocks, name) ? mocks[name] : load.call(this, name, ...args);
};
function claim(id, options) {
  return { claimType: "voter", status: "matched", communityIds: [id], jurisdictionIds: [], expiresAt: null,
    verifiedAt: new Date("2021-01-01"), reviewerId: "automated_voter_file_provider",
    revocationReason: null, reviewedAt: null, ...options };
}
function login(id, place, moderator = false) {
  member = { id, accountId: "account-" + id, moderator, community: "carson-city" };
  account = { userId: id, status: "active", verificationClaims: place ? [claim(place)] : [] };
}

async function main() {
  const { topicById, topicHref } = require("../lib/issue-tracker/topics");
  const { issueDestination } = require("../lib/issue-tracker/organize");
  const {
    issuePetitionAccess: access, issuePetitionBoard: board, publicIssuePetitions: list,
    changeIssuePetition: change, petitionsHref, startHref,
  } = require("../lib/petitions/issue-petitions");
  const { updateIssuePetition: update } = require("../lib/petitions/issue-actions");
  const { IssuePetitionCreate, IssuePetitions, IssuePetitionList } = require("../components/domain/petition-issues");
  const indexPage = require("../app/petitions/page").default;
  const createPage = require("../app/petitions/create/page").default;
  const boardPage = require("../app/petitions/issues/[issueId]/page").default;
  const topic = topicById("carson-data-centers");
  const county = topicById("washoe-surveillance");
  const title = "Request <water> figures";
  const request = "Please share the latest available figures and supporting public documents.";
  const form = (action, row, options) => {
    const input = new FormData();
    for (const [name, value] of Object.entries({
      action, issue: topic.id, petition: row?.id, revision: row?.revision, confirm: "yes",
      accountId: "forged", author: "forged", moderator: "true", returnPath: "//not.example", ...options,
    })) if (value !== undefined) input.set(name, value);
    return input;
  };
  const row = async () => (await board(topic)).rows[0];
  const create = async (options) => form("create", await access(topic), { title, request, ...options });
  const page = query => createPage({ searchParams: Promise.resolve(query) });
  const view = query => boardPage({ params: Promise.resolve({ issueId: topic.id }), searchParams: Promise.resolve(query) });
  const status = (input, target) => assert.rejects(update(input), e => e.message === target);

  for (const t of [topic, county]) {
    for (const path of [petitionsHref(t), startHref(t)]) assert.equal(issueDestination(path), path);
  }
  const index = html(await indexPage({ searchParams: Promise.resolve({ communityId: county.communityId }) }));
  assert.ok(index.includes(county.title) && !index.includes(topic.title));
  assert.doesNotMatch(index, /Verified in/);
  assert.equal((await page({ issue: topic.id })).props.topic, topic);
  for (const query of [{ issue: "" }, { issue: "__proto__" }, { issue: [topic.id] },
      { issue: topic.id, communityId: county.communityId }, { issue: topic.id, organizationId: "org" },
      { issue: topic.id, issueText: "preselected" }]) await assert.rejects(page(query), /404/);
  await assert.rejects(view({ communityId: county.communityId }), /404/);
  await assert.rejects(view({}), e => e.message === petitionsHref(topic));
  assert.equal(legacyReads, 0);
  await assert.rejects(page({}), /verification/);
  assert.equal(legacyReads, 1);
  const guest = html(await IssuePetitionCreate({ topic }));
  assert.ok(guest.includes(topicHref(topic)) && guest.includes(encodeURIComponent(startHref(topic))));
  assert.doesNotMatch(guest, /<form/);
  assert.ok(guest.includes("/account/verification") && guest.includes("/account/security/mfa/challenge"));
  await assert.rejects(change(topic, await create()), /signin/);

  for (const place of ["reno", "sparks", "Washoe County, NV", "washoe-county"]) {
    login("private-author", place);
    assert.ok((await access(county)).eligible && !(await access(topic)).eligible);
  }
  for (const place of ["carson-city", "Carson City, NV", "carson-city-county"]) {
    login("private-author", place);
    assert.ok((await access(topic)).eligible && !(await access(county)).eligible);
  }
  const future = new Date(Date.now() + 86_400_000);
  const past = new Date(Date.now() - 86_400_000);
  for (const invalid of [
    { verifiedAt: null }, { verifiedAt: future }, { revocationReason: "superseded" },
    { reviewerId: null }, { reviewerId: "independent", reviewedAt: null },
    { reviewerId: "independent", reviewedAt: future }, { reviewerId: member.id, reviewedAt: past },
    { reviewerId: member.accountId, reviewedAt: past },
  ]) {
    account.verificationClaims = [claim("carson-city", invalid), claim("reno")];
    assert.ok(!(await access(topic)).eligible && (await access(county)).eligible);
  }
  account.verificationClaims = [claim("carson-city", { reviewerId: "independent", reviewedAt: past })];
  assert.equal((await access(topic)).eligible, true);
  login("private-author", "reno");
  assert.equal((await access(county)).eligible, true);
  account.verificationClaims.push(claim("carson-city", { claimType: "residency" }),
    claim("carson-city", { expiresAt: "2000-01-01" }), claim("carson-city", { status: "pending" }));
  assert.equal((await access(topic)).eligible, false);
  await assert.rejects(change(topic, await create({ revision: "0".repeat(64) })), /verification/);
  login("private-author", "Carson City, NV");
  assert.equal((await access(topic)).eligible, true);
  assert.equal((await access(county)).eligible, false);
  account.disabledAt = new Date();
  assert.equal((await access(topic)).member, false);
  login("private-author", "carson-city");
  const editor = html(await IssuePetitionCreate({ topic }));
  assert.ok(editor.includes(topic.title) && editor.includes(topic.question));
  assert.match(editor, /<textarea[^>]*required[^>]*><\/textarea>/);
  assert.match(editor, /type="checkbox"[^>]*required/);
  for (const options of [{ confirm: undefined }, { title: "No" }, { title: "multi\nline" }, { request: "tiny" }])
    await assert.rejects(change(topic, await create(options)), /invalid/);
  const duplicate = await create();
  duplicate.append("issue", county.id);
  await status(duplicate, "/petitions");
  await assert.rejects(change(county, await create()), /invalid/);
  assert.equal(files.size, 0);

  conflict = true;
  await status(await create(), startHref(topic) + "&result=unavailable");
  conflict = false;
  assert.equal(files.size, 0);
  const id = await change(topic, await create());
  const author = await row();
  assert.ok(author.owner && author.count === 0 && !author.signed);
  assert.deepEqual(await list(county), []);
  await assert.rejects(change(topic, await create()), /duplicate/);
  await assert.rejects(change(topic, form("report", author)), /restricted/);
  login("private-signer", "carson-city");
  await assert.rejects(change(topic, form("sign", author)), /changed/);
  const signer = await row();
  await assert.rejects(change(topic, form("withdraw", signer)), /restricted/);
  await assert.rejects(change(topic, form("remove", signer)), /restricted/);
  await assert.rejects(change(topic, form("sign", signer, { confirm: undefined })), /invalid/);
  await status(form("sign", signer), petitionsHref(topic) + "&result=saved#petition-" + id);
  await change(topic, form("sign", signer));
  assert.equal((await row()).count, 1);
  const projection = (await list(topic))[0];
  assert.deepEqual(Object.keys(projection).sort(), ["count", "created", "id", "request", "title"]);
  member = null;
  const guestBoard = html(await IssuePetitionList({ topic }));
  assert.match(guestBoard, /1 signature/);
  assert.match(guestBoard, /&lt;water&gt;/);
  assert.doesNotMatch(guestBoard, /private-author|private-signer|<form|forged/);
  assert.ok(html(await IssuePetitions({ topic })).includes("#petition-" + id));
  login("private-signer", "carson-city");
  account.verificationClaims[0].revocationReason = "superseded";
  await assert.rejects(change(topic, form("sign", signer)), /verification/);
  assert.equal((await row()).count, 1);
  login("private-signer", "washoe-county");
  await assert.rejects(change(topic, form("sign", signer)), /verification/);
  await change(topic, form("unsign", signer));
  assert.equal((await row()).count, 0);
  login("mod", null, true);
  await assert.rejects(change(topic, form("remove", await row())), /restricted/);
  login("reporter");
  await change(topic, form("report", await row()));
  assert.equal((await row()).reported, true);
  assert.equal((await row()).canRemove, false);
  login("mod", null, true);
  assert.equal((await row()).canRemove, true);
  await change(topic, form("remove", await row()));
  assert.deepEqual(await list(topic), []);
  login("private-author", "carson-city");
  await change(topic, await create());
  await assert.rejects(change(topic, form("sign", author)), /changed/);
  await change(topic, form("withdraw", await row()));
  assert.deepEqual(await list(topic), []);
  await change(topic, await create());
  await assert.rejects(change(topic, await create({ title: "Another title" })), /rate/);
  // A Reno resident and a Sparks resident both qualify for Washoe.
  // A Carson voter can read the same petition but cannot sign it.
  login("county-author", "reno");
  await change(county, form("create", await access(county), { issue: county.id, title, request }));
  const countyRow = async () => (await board(county)).rows[0];
  const countyAuthor = await countyRow();
  login("county-member", "sparks");
  await change(county, form("sign", await countyRow(), { issue: county.id }));
  login("foreign-member", "carson-city-county");
  await assert.rejects(change(county, form("sign", await countyRow(), { issue: county.id })), /verification/);
  assert.equal((await list(county))[0].count, 1);
  login("county-author", "reno");
  await change(county, form("withdraw", countyAuthor, { issue: county.id }));
  assert.deepEqual(await list(county), []);
  login("private-author", "carson-city");
  const stored = [...files.values()][0];
  const stale = await row();
  stored.rows[0].request = "A different request since the form was opened.";
  await assert.rejects(change(topic, form("sign", stale)), /changed/);
  stored.rows[0].status = "draft";
  await assert.rejects(list(topic), /unavailable/);
  stored.rows[0].status = "published";
  stored.community = county.communityId;
  await assert.rejects(list(topic), /unavailable/);
  offline = true;
  assert.match(html(await IssuePetitions({ topic })), /temporarily unavailable/);
  console.log("Issue petitions passed across scoped routes, voter checks, opt-in, private signatures, public counts, withdrawal, moderation and storage conflicts.");
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => { Module._load = load; });
