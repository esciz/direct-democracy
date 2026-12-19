// Run against a local app and a disposable, email-confirmed citizen account.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function checkMemberNavigation() {
  const url = new URL(process.env.CIVIC_SMOKE_BASE_URL || "http://127.0.0.1:3000");
  const email = process.env.CIVIC_SMOKE_EMAIL;
  const password = process.env.CIVIC_SMOKE_PASSWORD;
  assert(["localhost", "127.0.0.1"].includes(url.hostname) && /^https?:$/.test(url.protocol), "Local server required");
  assert(email?.endsWith(".invalid") && password, "Use a local fixture with a .invalid email address");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await context.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(error.name));
    const go = async path => {
      await page.goto(url.origin + path, { waitUntil: "networkidle" });
      await page.waitForFunction(() => {
        const main = document.querySelector("main")?.innerText.trim();
        return main && !main.includes("Preparing the civic view");
      });
      const text = await page.locator("main").innerText();
      assert(!/could not be loaded cleanly|This civic page is not available|Application error/.test(text), path);
    };
    await go("/");
    await page.getByRole("button", { name: "Sign in, create account or explore" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Sign in", exact: true }).click();
    await page.fill("#sign-in-email", email);
    await page.fill("#sign-in-password", password);
    await page.locator("form").getByRole("button", { name: "Sign in", exact: true }).click();
    const account = page.getByRole("button", { name: "Profile and more" });
    const dialog = page.getByRole("dialog");
    await account.click();
    const links = await dialog.locator("a").evaluateAll(items => items.map(a => a.getAttribute("href")));
    const routes = ["/profile", "/profile/activity", "/profile/updates", "/voting/history", "/notifications",
      "/messages", "/account/verification", "/account/security/change-password", "/explore?category=communities&favorites=1"];
    for (const path of routes) assert(links.includes(path), path);
    await dialog.getByRole("button", { name: "Use dark mode" }).click();
    await dialog.getByRole("link", { name: "Profile", exact: true }).click();
    await page.waitForURL(url.origin + "/profile");
    for (const path of routes) {
      await go(path);
      assert.equal(new URL(page.url()).pathname, path.split("?")[0]);
      assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      assert(await account.isVisible());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path);
      if (path === "/profile") {
        const publicPage = page.getByRole("link", { name: "View public profile", exact: true });
        if (await publicPage.isVisible()) {
          const href = await publicPage.getAttribute("href");
          assert(href.startsWith("/citizens/") && !href.includes("/identity_"));
          await go(href);
          assert.equal(await page.getByRole("button", { name: "Follow", exact: true }).count(), 0);
        } else {
          await page.getByRole("link", { name: "Profile privacy", exact: true }).click();
          await page.getByRole("button", { name: "Make profile public" }).waitFor();
        }
      }
    }
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.locator("#global-create-menu").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("#global-create-menu").waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await account.click();
    await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByRole("button", { name: "Sign in, create account or explore" }).waitFor();
    await go("/profile");
    assert.equal(new URL(page.url()).pathname, "/auth");
    await page.locator("#sign-in-email").waitFor();
    assert.deepEqual(errors, []);
    console.log("Member navigation, profile visibility, theme persistence, create menu and logout passed.");
  } finally {
    await browser.close();
  }
}
checkMemberNavigation().catch(error => { console.error(error); process.exitCode = 1; });
