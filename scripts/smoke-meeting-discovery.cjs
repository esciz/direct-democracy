const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  mkdirSync('.local/meeting-first-review', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('scroll-behavior', 'auto', 'important')));
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = process.env.CIVIC_SMOKE_BASE_URL ?? 'http://localhost:3000';
  const click = async locator => {
    await page.addStyleTag({ content: 'html{scroll-behavior:auto!important}' });
    await locator.evaluate(element => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await locator.click();
  };
  try {
    assert.equal((await page.goto(base, { waitUntil: 'networkidle', timeout: 60000 })).status(), 200);
    await page.getByRole('heading', { name: 'Your civic action card', exact: true }).waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Primary navigation', exact: true }).getByRole('link', { name: 'Meetings', exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/home-desktop.png', fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).getByRole('link').count(), 5);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/home-mobile.png', fullPage: true });
    const theme = () => page.locator('html').getAttribute('data-theme');
    const accountMenu = page.getByRole('button', { name: 'Sign in, create account or explore' });
    assert.equal(await theme(), 'civic-light');
    await accountMenu.click();
    await page.getByRole('button', { name: 'Use dark mode' }).click();
    assert.equal(await theme(), 'dark');
    await page.reload({ waitUntil: 'networkidle', timeout: 60000 });
    assert.equal(await theme(), 'dark');
    await accountMenu.click();
    await page.getByRole('button', { name: 'Use light mode' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await theme(), 'civic-light');
    assert.equal(await page.evaluate(() => localStorage.getItem('dd-theme')), 'civic-light');
    const tabs = page.getByRole('tablist', {name:'Civic actions'}).getByRole('tab');
    assert.deepEqual(await tabs.allTextContents(), ['Vote','Issues','Meetings','Voices','Polls','Petitions']);
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true');
    for(const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      assert.equal(await page.getByRole('tabpanel').count(), 1);
      assert.ok((await page.getByRole('tabpanel').innerText()).length > 40);
    }
    await tabs.first().click();
    await page.getByRole('button', { name:'I want to…' }).click();
    assert.equal(await page.getByRole('dialog').getByRole('button').count(), 11);
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { name:'Your local brief', exact:true }).waitFor();
    await page.locator('header button[aria-haspopup=dialog]').first().click();
    await page.getByRole('combobox', { name: 'Your Nevada city or county', exact: true }).selectOption('carson-city');
    await Promise.all([
      page.waitForURL(url => url.pathname === '/events' && url.searchParams.get('communityId') === 'carson-city'),
      click(page.getByRole('dialog').getByRole('link', { name: 'Find local meetings', exact: true })),
    ]);
    await page.getByRole('heading', { name: 'Meetings in Carson City', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('source'), 'official');
    await click(page.getByRole('link', { name: 'School boards', exact: true }));
    await page.waitForURL(url => url.searchParams.get('meetingCategory') === 'schools');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Your community', { exact: true }).selectOption('washoe-county');
    await Promise.all([
      page.waitForURL(url => url.searchParams.get('communityId') === 'washoe-county'),
      click(page.getByRole('button', { name: 'Find meetings', exact: true })),
    ]);
    assert.equal(new URL(page.url()).searchParams.get('meetingCategory'), 'schools');
    await click(page.getByRole('link', { name: 'Official calendars', exact: true }).first());
    await page.waitForURL(url => url.searchParams.get('status') === 'sources');
    assert.equal(new URL(page.url()).searchParams.get('communityId'), 'washoe-county');
    await page.waitForLoadState('networkidle');
    assert.equal(new URL(page.url()).searchParams.get('meetingCategory'), 'schools');
    assert.equal(await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).locator('[aria-current="page"]').innerText(), 'Meetings');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/meetings-mobile.png', fullPage: true });

    const participation = page.getByRole('link', { name: 'How to participate', exact: true }).first();
    await participation.waitFor();
    await click(participation);
    await page.getByRole('heading', { name: 'How to take part', exact: true }).waitFor();
    assert.equal(await page.locator('#participate').getByText('Meeting-specific comment rules and deadlines have not been confirmed in this guide.', { exact: true }).count(), 1);
    assert.equal(await page.locator('#participate').getByRole('link', { name: 'Check with the host', exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/participation-mobile.png', fullPage: true });
    await click(page.locator('header').getByRole('link', { name: 'Explore', exact: true }).first());
    await click(page.getByRole('button', { name: 'All sections', exact: true }));
    const directory = page.getByRole('dialog', { name: 'All sections' });
    await directory.getByRole('searchbox').fill('campaign funding');
    await click(directory.getByRole('link', { name: 'Campaign funding', exact: true }));
    await page.locator('#campaign-funding').waitFor();
    const sections = page.getByRole('navigation', { name: 'Accountability', exact: true });
    await click(sections.getByRole('link', { name: 'Spending', exact: true }));
    const books = page.getByRole('navigation', { name: 'Select a checkbook' });
    // Click through both books. A URL change alone can leave the previous totals in view.
    for (const [name, label] of [['Carson City', 'Net expenses marked paid'], ['Washoe County', 'Net expenses posted']]) {
      await click(books.getByRole('link', { name, exact: true }));
      await page.getByText(label, { exact: true }).waitFor();
      assert.equal(await books.locator('[aria-current="page"]').innerText(), name);
    }
    await click(sections.getByRole('link', { name: 'Records', exact: true }));
    const records = page.getByRole('navigation', { name: 'Investigate public records' });
    await records.waitFor();
    assert.equal(await records.getByRole('link').count(), 8);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    console.log(JSON.stringify({ exploreAndAccountability: 'passed', publicHome: 'passed', themePersistence: 'passed', mobileNavigation: 'passed', communitySelection: 'passed', categoryPersistence: 'passed', sourceFallbackAndParticipation: 'passed', horizontalOverflow: false, browserErrors: errors }));
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log({ failedAt: page.url(), headings: await page.locator('h1').allTextContents() });
    await page.screenshot({ path: '.local/meeting-first-review/failure.png', fullPage: true });
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
