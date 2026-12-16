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
    await page.getByRole('heading', { name: 'Know what is being decided. Know how to take part.', exact: true }).waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Primary navigation', exact: true }).getByRole('link', { name: 'Meetings', exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/home-desktop.png', fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).getByRole('link').count(), 5);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: '.local/meeting-first-review/home-mobile.png', fullPage: true });
    await page.getByLabel('Your Nevada city or county', { exact: true }).selectOption('carson-city');
    await Promise.all([
      page.waitForURL(url => url.pathname === '/events' && url.searchParams.get('communityId') === 'carson-city'),
      click(page.getByRole('button', { name: 'Find local meetings', exact: true })),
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
    console.log(JSON.stringify({ publicHome: 'passed', mobileNavigation: 'passed', communitySelection: 'passed', categoryPersistence: 'passed', sourceFallbackAndParticipation: 'passed', horizontalOverflow: false, browserErrors: errors }));
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log({ failedAt: page.url(), headings: await page.locator('h1').allTextContents() });
    await page.screenshot({ path: '.local/meeting-first-review/failure.png', fullPage: true });
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
