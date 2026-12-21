// Exercise private follows and server redirects entirely in memory.
const assert = require("node:assert/strict");
const Module = require("node:module");
const files = new Map();
const topics = [{ id: "river", communityId: "county" }, { id: "road", communityId: "city" }];
const token = n => n.toString(16).padStart(64, "0");
const href = topic => "/issues/tracker/" + topic.id + "?communityId=" + topic.communityId;
let member = null, unavailable = false, conflict = false, authDown = false;
let version = token(0), tokens = [token(1)], lookups = 0, reads = 0;
const mocks = {
  "server-only": {},
  "next/navigation": { redirect: path => { throw new Error(path); } },
  "next/cache": { revalidatePath: () => {} },
  "@/lib/participation/member": { participationMember: async () => {
    if (authDown) throw Error("session_unavailable");
    return member;
  } },
  "@/lib/participation/storage": {
    readCollection: async (key, empty) => {
      reads++;
      if (unavailable) throw Error("read_unavailable");
      return structuredClone(files.get(key) ?? empty());
    },
    changeCollection: async (key, empty, apply) => {
      const data = structuredClone(files.get(key) ?? empty());
      const result = await apply(data);
      if (conflict) throw Error("storage_version_changed");
      files.set(key, data);
      return result;
    },
  },
  "./topics": { topicById: id => topics.find(t => t.id === id), topicHref: href },
  "./timeline": { getTimeline: async () => {
    lookups++;
    return { events: tokens.map(token => ({ token })), version };
  } },
};

const load = Module._load;
Module._load = function (name, ...args) {
  return Object.hasOwn(mocks, name) ? mocks[name] : load.call(this, name, ...args);
};

async function main() {
  const { trackerViewer } = require("../lib/issue-tracker/follows.ts");
  const { updateTracker } = require("../lib/issue-tracker/actions.ts");
  async function submit(intent, status, id = "river", revision = version) {
    const form = new FormData();
    for (const [name, value] of Object.entries({
      intent, id, version: revision, returnPath: "//external.example", accountId: "other", token: token(999),
    })) form.set(name, value);
    const topic = topics.find(t => t.id === id);
    const expected = topic && ["follow", "read", "unfollow"].includes(intent)
      ? href(topic) + "&tracker=" + status : "/issues/tracker?tracker=error";
    await assert.rejects(updateTracker(form), error => error.message === expected);
  }

  assert.deepEqual(await trackerViewer(), { canFollow: false, available: true, follows: {} });
  for (const intent of ["read", "follow", "unfollow"]) await submit(intent, "signin");
  authDown = true;
  assert.equal((await trackerViewer()).available, false);
  await submit("follow", "error");
  authDown = false;
  assert.equal(reads + files.size + lookups, 0);

  member = { accountId: "owner", id: "profile" };
  await submit("publish", "error");
  await submit("follow", "error", "__proto__");
  await submit("follow", "changed", "river", "");
  assert.equal(lookups, 0);
  await submit("follow", "changed", "river", token(5));
  await submit("read", "changed");
  assert.equal(files.size, 0);
  await submit("follow", "followed");
  const [ownerKey] = files.keys();
  assert.match(ownerKey, /^issue-follows-v1-[a-f0-9]{64}$/);
  assert.deepEqual((await trackerViewer()).follows, { river: [token(1)] });

  version = token(6);
  tokens = [token(2)];
  await submit("follow", "changed");
  await submit("read", "changed", "river", token(0));
  conflict = true;
  await submit("read", "error");
  conflict = false;
  assert.deepEqual((await trackerViewer()).follows, { river: [token(1)] });
  await submit("read", "read");
  // A partial refresh keeps the missing, previously seen token.
  assert.deepEqual((await trackerViewer()).follows, { river: [token(2), token(1)] });
  await submit("follow", "followed", "road");
  for (const offset of [10, 260, 510]) {
    tokens = Array.from({ length: 250 }, (_, index) => token(index + offset));
    version = token(offset);
    await submit("read", "read");
  }
  const viewer = await trackerViewer();
  assert.equal(viewer.follows.river.length, 500);
  assert.deepEqual(viewer.follows.river.slice(0, 250), tokens);
  assert.deepEqual(viewer.follows.road, [token(2)]);

  member = { accountId: "other", id: "profile" };
  assert.deepEqual((await trackerViewer()).follows, {});
  await submit("follow", "followed");
  assert.equal(files.size, 2);
  member = { accountId: "owner", id: "profile" };
  const before = lookups;
  await submit("unfollow", "unfollowed", "river", "");
  assert.equal(lookups, before);
  await submit("read", "changed");
  assert.deepEqual((await trackerViewer()).follows, { road: [token(2)] });
  unavailable = true;
  assert.deepEqual(await trackerViewer(), { canFollow: true, available: false, follows: {} });
  unavailable = false;
  files.set(ownerKey, { road: ["invalid"] });
  assert.equal((await trackerViewer()).available, false);
  await submit("read", "error", "road");
  assert.deepEqual(files.get(ownerKey), { road: ["invalid"] });
  console.log("Private issue follows passed for session guards, scoped redirects, account isolation, stale updates, partial refresh and storage errors.");
}

main().finally(() => { Module._load = load; }).catch(error => { console.error(error); process.exitCode = 1; });
