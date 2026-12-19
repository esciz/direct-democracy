// Exercise the actual production page with a populated runtime, on loopback only.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { mkdirSync, writeFileSync } = require("node:fs");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");

async function check() {
  const browser = await chromium.launch({ headless: true });
  const base = "http://127.0.0.1:" + Number(process.argv[2] || 3000);
  const preview = process.argv.includes("--preview");
  const parts = [];
  let css = "";
  const expected = {
    trails: "From campaign filings", grants: "December allocations", invoices: "INUS359703",
    minutes: "263 written vote statements", campaigns: "70 reports", businesses: "65 entries", motions: "15 still rely", payments: "Solenis",
  };
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 960 } });
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        width + " overflow on " + page.url());
      for (const [section, term] of Object.entries(expected)) {
        const response = await page.goto(base + "/records?section=" + section, { waitUntil: "domcontentloaded" });
        assert.equal(response.status(), 200);
        await page.locator('a[aria-current=page][href="/records?section=' + section + '"]').first().waitFor();
        const text = await page.locator("body").innerText();
        assert.ok(text.includes(term), section + " missing " + term + " " + page.url() + " " + text.slice(0, 520));
        await fits();
        if (preview && width === 1280) {
          // Export the tested public components only, without application scripts,
          // browser state, navigation to localhost or the private research data.
          if (!css) css = await page.evaluate(() => Array.from(document.styleSheets)
            .flatMap(s => Array.from(s.cssRules, rule => rule.cssText)).join("\n"));
          parts.push(await page.locator('form[action="/records"]').evaluate((form, section) => {
            const copy = form.parentElement.cloneNode(true);
            copy.id = section;
            copy.classList.add("collection");
            copy.querySelector("form").remove();
            for (const a of copy.querySelectorAll("a")) {
              if (a.pathname === "/records") a.setAttribute("href", "#" + new URL(a.href).searchParams.get("section"));
              else if (!a.href.startsWith("https://")) a.remove();
            }
            return copy.outerHTML;
          }, section));
        }
        if (section === "minutes") {
          assert.equal(await page.locator("article").count(), 45);
          assert.equal(await page.locator("article a[href*='_Draft_Minutes']").count(), 3);
          const plateau = page.locator("article").filter({ hasText: "Carson City · 2026-12-03" });
          await plateau.locator("summary").click();
          assert.equal(await plateau.locator("a[href*='download/pdf/']").count(), 5);
          const project = await plateau.innerText();
          assert.match(project, /two 4–1 approvals/);
          assert.match(project, /approval remains provisional/);
          for (const seconds of [2408, 2671, 2905, 5526]) {
            assert.equal(await plateau.locator('a[href$="9i206PBCZyY&t=' + seconds + 's"]').count(), 1);
          }
          for (const term of ["$81,342.50", "$8,657.50", "$5,400.00", "$203.10", "uncleared", "excluded"]) assert.ok(project.includes(term), term);
          await fits();
          assert.equal(await page.locator("article a").filter({ hasText: "Official vote table" }).count(), 4);
          assert.equal(await page.locator("article a").filter({ hasText: "Signed approval" }).count(), 2);
          assert.match(text, /4 votes. 1 vote remains provisional/);
          await page.locator("article").filter({hasText: "Washoe County · 2026-11-17"}).locator("summary").click();
          assert.equal(await page.locator("article a").filter({ hasText: "Later vote" }).count(), 4);
          await fits();
          assert.match(text, /Carson City · 2026-11-02/);
          assert.match(text, /One body outstanding/);
          await page.getByText("See how the motions differed").click();
          const minutes = await page.locator("body").innerText();
          assert.ok(minutes.includes("Failed 2–4") && minutes.includes("Passed 5–1"));
          assert.match(text, /11 consent items/);
          assert.match(text, /26-0807 through 26-0810/);
        }
        if (section === "campaigns") {
          assert.match(text, /910 summary figures and 3,055 itemized entries/);
          await page.getByText("What this check covered").click();
          assert.match(await page.locator("body").innerText(), /13 summary lines/);
          await fits();
          assert.match(text, /19 of 21/);
          await page.getByText("How we check for activity", { exact: false }).first().click();
          const activity = await page.locator("body").innerText();
          for (const term of ["$15,811.06", "$14,711.15", "$9,099.34", "$865.00", "$610.65", "79 transaction dates", "Q3 records remain open"]) assert.ok(activity.includes(term), term);
          await fits();
          assert.match(text, /matched all 40 reviewed campaign report links/);
          assert.equal(await page.locator("article").count(), 70);
          await page.getByText("How the schedules compare", { exact: false }).first().click();
          const summary = await page.locator("body").innerText();
          assert.ok(summary.includes("$15,654.37") && summary.includes("$3,701.87"));
          await page.getByText("Quarterly links", { exact: false }).first().click();
          assert.equal(await page.locator("a").filter({ hasText: "Earlier version" }).count(), 5);
          await page.locator("article summary").first().click();
          await fits();
        }
        if (section === "motions") {
          assert.equal(await page.locator("article").count(), 40);
          assert.match(text, /Bill 1965/);
          assert.match(text, /Bill 1967/);
          assert.equal(await page.locator("article a[href*='MetaViewer']").count(), 26);
          await page.locator("article summary").first().click();
          await fits();
        }
        if (section === "businesses") {
          assert.match(text, /Donald A. Pattalock/);
          assert.match(text, /John Thayer/);
          assert.match(text, /Source notes cover 40 names/);
          assert.match(text, /Troy McWhinney/);
          assert.match(text, /Frances Lepori/);
          assert.equal(await page.locator("article").filter({ hasText: "Christopher Jones" }).count(), 2);
          await page.getByText("See all 19 registered managing members").click();
          assert.match(await page.locator("body").innerText(), /James C DeVolid/);
          await fits();
          assert.match(text, /State contributor record/);
          assert.match(text, /National Financial Services Wire/);
          assert.doesNotMatch(text, /Witt III/);
          assert.match(text, /Jessica Lucil Seitz/);
          assert.match(text, /Victor Parry Rameker/);
          assert.match(text, /Century Nevada Acquisition/);
          assert.match(text, /Eldorado HoldCo/);
          assert.match(text, /Who authorized this contribution remains unverified/);
        }
        if (section === "trails") {
          assert.ok(text.includes("$29,080.14 above") && text.includes("$26,421.82 below"));
          assert.ok(text.includes("Excluded from the exact-name total"));
          await page.locator("article summary").first().click();
          await fits();
          await page.locator('input[name="q"]').fill("6500006463");
          await page.locator('form[action="/records"] button').filter({ hasText: "Search" }).click();
          await page.waitForURL(/q=6500006463/);
          assert.equal(await page.locator("article").count(), 1);
          assert.match(await page.locator("article").first().innerText(), /Riverbend/);
        }
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(width + "px records search, links and layouts passed");
    }
    if (preview) {
      const path = resolve(".local/nevada-records.html");
      mkdirSync(".local", { recursive: true });
      const style = css.replace(/url\([^)]+\)/g, "none") +
        "body{padding:1rem} .collection{display:none} .collection:target,body:not(:has(.collection:target)) #trails{display:block}";
      const html = '<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Nevada records · Offline review</title>' +
        "<style>" + style + "</style><body>" + parts.join("\n") + "</body></html>";
      assert.doesNotMatch(html, /<script|<iframe|127\.0\.0\.1|file:\/\/|\.local\//i);
      writeFileSync(path, html);
      const offline = await browser.newPage({ viewport: { width: 390, height: 900 } });
      await offline.goto(pathToFileURL(path).href);
      await offline.locator("#trails h1").waitFor();
      await offline.locator('#trails a[href="#grants"]').click();
      await offline.locator("#grants h1").waitFor();
      assert.equal(await offline.locator(".collection:visible").count(), 1);
      await offline.close();
      console.log("Offline review saved to", path);
    }
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
