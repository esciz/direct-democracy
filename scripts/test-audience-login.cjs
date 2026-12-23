// Exercise the real sign-in and MFA actions using isolated fake accounts.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { renderToStaticMarkup } = require("react-dom/server");
const account = { id: "example", role: "citizen", emailVerificationStatus: "verified", mfaEnabled: true };
const revoked = [];
let token = "resident", credentialsOK = false, factorOK = false;
const mocks = {
  "server-only": {},
  "next/navigation": { redirect(path) { throw Error("go " + path); } },
  "next/headers": { cookies: async () => ({
    get: () => ({value:token}), set: (_, value) => { token=value; }, delete: () => {},
  }) },
  "@/lib/server/auth-session": { getCurrentSessionUser: async () => account },
  "@/lib/identity/durable-accounts": {
    authenticateDurableLocalAccount: async () => ({ok:credentialsOK, account, sessionToken:"new-" + account.role}),
  },
  "@/lib/identity/durable-sessions": {
    revokeDurableSession: async value => revoked.push(value),
    rotateDurableSession: async (value, options) => {
      assert.equal(value, "new-admin");
      assert.ok(options.mfaAuthenticatedAt instanceof Date);
      return "confirmed";
    },
  },
  "@/lib/identity/durable-security": { verifyDurableMfaChallenge: async () => ({ok:factorOK}) },
};
const load = Module._load;
Module._load = function(name, ...args) {
  return Object.hasOwn(mocks, name) ? mocks[name] : load.call(this, name, ...args);
};

async function test() {
  const {signInWithDemoCredentials: signIn} = require("../lib/auth/actions.ts");
  const {confirmMfaChallengeAction: confirm} = require("../app/account/security/mfa/actions.ts");
  const auth = require("../app/auth/page.tsx").default;
  const html = renderToStaticMarkup(await auth({searchParams:Promise.resolve({next:"/admin/audience"})}));
  assert.match(html, /Switch to an admin account/);
  assert.match(html, /name="destination" value="\/admin\/audience"/);
  await assert.rejects(auth({searchParams:Promise.resolve({next:"/admin/operations"})}), /^Error: go \/$/);
  const data = new FormData();
  data.set("destination","/admin/audience");
  data.set("email","test@example.test");
  data.set("password","test fixture only");
  assert.equal((await signIn({},data)).status,"error");
  assert.equal(token,"resident");
  credentialsOK=true;
  assert.equal((await signIn({},data)).status,"error");
  assert.equal(token,"resident");
  assert.deepEqual(revoked,["new-citizen"]);
  account.role="admin";
  await assert.rejects(signIn({},data),/go \/account\/security\/mfa\/challenge\?next=%2Fadmin%2Faudience$/);
  assert.equal(token,"new-admin");
  assert.deepEqual(revoked,["new-citizen","resident"]);
  assert.equal((await confirm({},data)).status,"error");
  assert.equal(token,"new-admin");
  factorOK=true;
  await assert.rejects(confirm({},data),/go \/admin\/audience$/);
  assert.equal(token,"confirmed");
  token="new-admin";
  data.set("destination","/admin/audience/other");
  assert.equal((await confirm({},data)).status,"success");
  console.log("Audience login, session preservation, MFA and fixed return path passed.");
}
test().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{Module._load=load;});
