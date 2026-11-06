// Everything around the editors: every screen loads clean, the sidebar, the
// search box, paging, a list row as a link, the theme, the phone drawer and the
// dashboard.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { COLLECTION_NAMES } from '@tmc/content/schema';
import { BASE, openBrowser, startCms, tinyPng } from './harness.js';

let stop;
let b;
before(async () => {
  stop = await startCms();
  b = await openBrowser();
});
after(async () => {
  await b?.close();
  await stop?.();
});

test('every screen loads with no error, and names itself "… - CMS"', async () => {
  const { page } = b;
  const screens = ['/pages', '/dashboard', '/media', '/media?view=table', '/search?q=concerto'];
  for (const name of COLLECTION_NAMES) {
    screens.push(`/collections/${name}/new`);
    if (name === 'pages') continue;
    screens.push(`/collections/${name}`);
    await page.goto(`${BASE}/collections/${name}`);
    const first = await page.locator('table.entries a[href^="/collections/"]').first().getAttribute('href');
    if (first) screens.push(first);
  }
  // A page editor, which carries blocks.
  await page.goto(`${BASE}/pages`);
  screens.push(await page.locator('a.page-tree-title').nth(1).getAttribute('href'));
  b.errors();

  for (const path of screens) {
    const response = await page.goto(BASE + path);
    assert.equal(response.status(), 200, path);
    assert.match(await page.title(), / - CMS$/, `${path} is titled`);
    await page.waitForLoadState('load');
    // The local bucket is empty, so a file the database names has no bytes
    // here. Everything else is an error.
    assert.deepEqual(b.errors().filter((e) => !/^404 .*\/thumb\//.test(e)), [], path);
  }
});

test('an unknown address is a 404 page, not a crash', async () => {
  const { page } = b;
  for (const path of ['/nothing-here', '/collections/nothing', '/collections/news/999999', '/media/uploads/nothing.png']) {
    assert.equal((await page.goto(BASE + path)).status(), 404, path);
  }
  b.errors();
});

test('the sidebar is A to Z, and marks where you are', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/quotes`);
  const labels = await page.locator('#sidebar-nav a').allTextContents();
  assert.deepEqual(labels, [...labels].sort((x, y) => x.localeCompare(y)));
  assert.equal(await page.locator('#sidebar-nav a[aria-current="page"]').textContent(), 'Quotes');

  const entry = await page.locator('table.entries a[href^="/collections/quotes/"]').first().getAttribute('href');
  await page.goto(BASE + entry);
  assert.equal(await page.locator('#sidebar-nav a[aria-current="page"]').textContent(), 'Quotes', 'still marked on a record');
});

test('the search box shows results as you type, and Escape closes them', async () => {
  const { page } = b;
  await page.goto(`${BASE}/pages`);
  const input = page.locator('search-box input[name="q"]');
  await input.fill('saxophone');
  const results = page.locator('search-box .global-search-results');
  await results.locator('a.global-search-row').first().waitFor();
  // Said, not flagged: a plain searchbox has no `aria-expanded`, and the count
  // arrives in a status line once typing stops.
  await page.locator('search-box [role="status"]').filter({ hasText: /result/ }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await results.isVisible(), false);

  // A result is a link to its editor.
  await input.fill('saxophone');
  await results.locator('a.global-search-row').first().waitFor();
  const href = await results.locator('a.global-search-row').first().getAttribute('href');
  await Promise.all([page.waitForURL(BASE + href), results.locator('a.global-search-row').first().click()]);
  // Settled, so a thumbnail the result's editor asks for is counted here and
  // not in the next test; a 404 on /thumb/ is a file this bucket never had.
  await page.waitForLoadState('networkidle');
  assert.deepEqual(b.errors().filter((e) => !/^404 .*\/thumb\//.test(e)), []);
});

test('a long list pages, and a row is a link anywhere on it', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/performances`);
  const info = await page.locator('.pagination-info').textContent();
  const firstPage = await page.locator('table.entries tbody tr').first().textContent();
  await page.locator('a.page-btn[aria-label="Next page"]').click();
  await page.waitForURL(/page=2/);
  assert.notEqual(await page.locator('table.entries tbody tr').first().textContent(), firstPage);
  assert.match(info, /of \d{3,}/, 'the total counts every performance');

  // The current page keeps its accent under the pointer: the ported hover rule
  // outranked `.active` and left dark text on a dark background.
  const current = page.locator('a.page-btn.active');
  const paint = () => current.evaluate((el) => getComputedStyle(el).backgroundColor);
  const resting = await paint();
  await current.hover();
  assert.equal(await paint(), resting, 'hovering the current page keeps its background');

  // A click on a cell that is not the title still opens the entry.
  const row = page.locator('table.entries tbody tr').first();
  const href = await row.locator('a').first().getAttribute('href');
  const cell = row.locator('td').last();
  await Promise.all([page.waitForURL(BASE + href), cell.click()]);
  assert.deepEqual(b.errors(), []);
});

test("emptying a list's search box shows the whole list again", async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/performances`);
  const all = await page.locator('.pagination-info').textContent();
  const box = page.locator('.toolbar input[name="q"]');
  await box.fill('concerto');
  await Promise.all([page.waitForURL(/q=concerto/), box.press('Enter')]);
  assert.notEqual(await page.locator('.pagination-info').textContent(), all, 'the search narrowed the list');

  // The clear button, Escape and deleting the text all empty the box the same
  // way: an input event with no value.
  await Promise.all([page.waitForURL(`${BASE}/collections/performances`), page.locator('.toolbar input[name="q"]').fill('')]);
  assert.equal(await page.locator('.pagination-info').textContent(), all);
  assert.equal(await page.locator('.toolbar input[name="q"]').inputValue(), '');

  // The media library keeps its folder and view, and drops only the search.
  await page.goto(`${BASE}/media?view=table&q=zzz`);
  await Promise.all([page.waitForURL(`${BASE}/media?view=table`), page.locator('input[aria-label="Search media"]').fill('')]);
  assert.deepEqual(b.errors(), []);
});

test('the theme follows the switch and survives a reload', async () => {
  const { page } = b;
  await page.goto(`${BASE}/pages`);
  await page.locator('theme-toggle button[data-theme-value="dark"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(await page.locator('theme-toggle button[data-theme-value="dark"]').getAttribute('aria-pressed'), 'true');
  await page.locator('theme-toggle button[data-theme-value="auto"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), undefined);
});

test('on a phone the menu opens as a drawer and closes three ways', async () => {
  const phone = await openBrowser({ width: 390, height: 844 });
  try {
    const { page } = phone;
    await page.goto(`${BASE}/pages`);
    const open = () => page.evaluate(() => document.body.classList.contains('menu-open'));
    // The toolbar's copy: the fallback trigger is hidden wherever a toolbar exists.
    const trigger = page.locator('.menu-trigger:visible');
    // Closed, it is out of the Tab order and out of what a screen reader reads.
    assert.equal(await page.locator('#sidebar-nav').isVisible(), false, 'the closed drawer is hidden');

    await trigger.click();
    assert.equal(await open(), true);
    await page.waitForFunction(() => document.activeElement?.id === 'menu-close');
    await page.locator('#menu-close').click();
    assert.equal(await open(), false, 'the close button');
    await page.waitForFunction(() => document.activeElement?.classList.contains('menu-trigger'));

    await trigger.click();
    await page.keyboard.press('Escape');
    assert.equal(await open(), false, 'Escape');

    await trigger.click();
    await page.locator('.menu-backdrop').click({ position: { x: 380, y: 400 } });
    assert.equal(await open(), false, 'a tap outside');

    await trigger.click();
    await Promise.all([page.waitForURL(`${BASE}/collections/news`), page.locator('#sidebar-nav a:has-text("News")').click()]);
    assert.deepEqual(phone.errors(), []);
  } finally {
    await phone.close();
  }
});

test('the dashboard counts every collection, and says when there is nothing to rebuild with', async () => {
  const { page } = b;
  await page.goto(`${BASE}/dashboard`);
  for (const name of COLLECTION_NAMES) {
    assert.equal(await page.locator(`a[href="${name === 'pages' ? '/pages' : `/collections/${name}`}"]`).count() > 0, true, name);
  }
  // This server has no DEPLOY_HOOK: the button is there and off, and a post
  // anyway is answered in words rather than an error.
  assert.equal(await page.locator('.rebuild button[type="submit"]').isDisabled(), true);
  const answer = await page.evaluate(async () => (await fetch('/dashboard', { method: 'POST' })).text());
  assert.match(answer, /No deploy hook is configured/);
  assert.deepEqual(b.errors(), []);
});

test('a media upload on a phone works from the field', async () => {
  const phone = await openBrowser({ width: 390, height: 844 });
  try {
    const { page } = phone;
    await page.goto(`${BASE}/collections/recordings/new`);
    await page.locator('media-picker[name="media.album_artwork"] [data-upload-input]').setInputFiles(tinyPng('phone'));
    await page.waitForFunction(() => document.querySelector('input[name="media.album_artwork"]').value.endsWith('.png'));
    assert.deepEqual(phone.errors(), []);
  } finally {
    await phone.close();
  }
});
