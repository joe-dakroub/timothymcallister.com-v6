// The editor's part of the accessibility audit, driven in a browser: a field
// that takes prose, a refused save that keeps its edits, the error text a
// field shows, the skip link, one heading per page, the colour scheme, the
// phone drawer, the cheatsheet dialog, moving a block one place, and the
// search box's count.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, openBrowser, save, startCms, submitAndWait } from './harness.js';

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

/** Presses Save & Publish and waits for whatever page comes back. */
async function submit(page) {
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.locator('button[form="entry-form"]').click(),
  ]);
}

test('a performance with a prose ticket link saves, and keeps its text and line break', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/performances/new`);
  const ticket = 'Free and open to the public\nDoors open at seven';
  await page.locator('#f-title').fill(`E2E prose ticket ${Date.now()}`);
  await page.locator('#f-date').fill('2024-05-06');
  await page.locator('#f-ticket_url').fill(ticket);
  await page.locator('#f-event_url').fill('Details to follow');

  assert.equal(await page.locator('#f-ticket_url').evaluate((el) => el.tagName), 'TEXTAREA');
  assert.equal(await page.locator('#entry-form').evaluate((form) => form.checkValidity()), true, 'the browser accepts the form');

  await save(page);
  await page.reload();
  assert.equal(await page.locator('#f-ticket_url').inputValue(), ticket, 'the text and its line break come back');
  assert.equal(await page.locator('#f-event_url').inputValue(), 'Details to follow');
  assert.deepEqual(b.errors(), []);
});

test('a refused save keeps what was typed and puts the focus on the reason', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  await page.locator('#f-title').fill('   ');
  await page.locator('#f-body').fill('A body that must not be lost.');
  await page.locator('#f-slug').fill('kept-slug');
  // The title's pattern refuses spaces in the browser now. Switched off here to
  // stand in for any refusal only the server can make, which is what this is
  // about: what the page does with one.
  await page.locator('#entry-form').evaluate((form) => { form.noValidate = true; });
  await submit(page);

  assert.equal(await page.locator('.flash.err').count(), 1, 'the refusal is shown');
  assert.equal(await page.evaluate(() => document.activeElement?.matches('.flash.err')), true, 'and has the focus');
  assert.equal(await page.locator('#f-body').inputValue(), 'A body that must not be lost.', 'the body is kept');
  assert.equal(await page.locator('#f-slug').inputValue(), 'kept-slug', 'and the slug');
  assert.equal(await page.locator('#f-title').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#f-title').getAttribute('aria-describedby'), 'save-error');
  assert.deepEqual(b.errors(), []);
});

test('a field left invalid shows its message and says so to a screen reader', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  const title = page.locator('#f-title');
  const message = page.locator('#e-title');

  assert.equal(await message.isVisible(), false, 'nothing is said before the field is touched');
  assert.equal(await title.getAttribute('aria-invalid'), null);

  await title.fill('   ');
  await title.blur();
  assert.equal(await title.evaluate((el) => el.matches(':user-invalid')), true);
  assert.equal(await message.isVisible(), true, 'the message shows');
  assert.match(await message.textContent(), /Spaces alone do not count/);
  assert.equal(await title.getAttribute('aria-invalid'), 'true');
  assert.match(await title.getAttribute('aria-describedby') ?? '', /\be-title\b/, 'and describes the field');

  await title.fill('A real title');
  assert.equal(await title.getAttribute('aria-invalid'), null, 'fixing it clears the state');
  assert.equal(await message.isVisible(), false);

  // A save with the date empty marks the date the same way.
  await page.locator('button[form="entry-form"]').click();
  assert.match(page.url(), /\/new$/, 'nothing was sent');
  assert.equal(await page.locator('#f-date').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#e-date').isVisible(), true);
  assert.deepEqual(b.errors(), []);
});

test('the skip link is the first Tab stop and lands on the page', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news`);
  await page.keyboard.press('Tab');
  const link = page.locator('a.skip-link');
  assert.equal(await link.evaluate((el) => el === document.activeElement), true, 'first in the Tab order');
  const box = await link.boundingBox();
  assert.ok(box && box.width > 1 && box.height > 1, 'and visible once it has focus');

  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main');
  // The next Tab starts inside the page, not back at the sidebar.
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('main'))), true);
  assert.deepEqual(b.errors(), []);
});

test('every page has exactly one h1, and the brand is not one', async () => {
  const { page } = b;
  for (const path of ['/dashboard', '/collections/news', '/collections/news/new', '/search?q=saxophone', '/collections/nope', '/no-such-page']) {
    await page.goto(BASE + path);
    assert.equal(await page.locator('h1').count(), 1, `one h1 on ${path}`);
    assert.equal(await page.locator('aside h1').count(), 0, `none in the sidebar on ${path}`);
  }
  b.errors();
});

test('the theme picker offers the other scheme, pins it, and gives the system back', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  const scheme = () => page.evaluate(() => document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'));
  const other = page.locator('theme-toggle button[data-theme-other]');
  assert.equal(await page.locator('theme-toggle button').count(), 2, 'two states, not three');
  assert.equal(await scheme(), 'light dark');

  // A light system is offered dark, and choosing it pins dark.
  await page.emulateMedia({ colorScheme: 'light' });
  assert.equal(await other.getAttribute('aria-label'), 'Dark');
  await other.click();
  assert.equal(await scheme(), 'dark');
  assert.equal(await other.getAttribute('aria-pressed'), 'true');

  // Before the first paint too, from the stored choice — and a system that
  // turns dark since does not undo the pin.
  await page.reload();
  assert.equal(await scheme(), 'dark');
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await other.getAttribute('aria-label'), 'Dark', 'the pin stays what it was');

  // Pressed again, it goes back to the system, and then offers the other one.
  await other.click();
  assert.equal(await scheme(), 'light dark');
  assert.equal(await other.getAttribute('aria-label'), 'Light');
  assert.equal(await page.locator('theme-toggle button[data-theme-value="auto"]').getAttribute('aria-pressed'), 'true');
  await page.emulateMedia({ colorScheme: 'light' });
  assert.deepEqual(b.errors(), []);
});

test('on a phone, the open drawer makes the page behind it inert', async () => {
  const phone = await openBrowser({ width: 390, height: 800 });
  try {
    const { page } = phone;
    await page.goto(`${BASE}/collections/news`);
    const trigger = page.locator('.toolbar-menu-trigger');
    assert.equal(await trigger.count(), 1, 'one trigger in the toolbar');

    await trigger.click();
    assert.equal(await page.locator('main').evaluate((el) => el.inert), true, 'main is inert');
    assert.equal(await page.locator('#sidebar').evaluate((el) => el.inert), false, 'the drawer is not');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'menu-close');
    // Tab stays in the drawer: nothing in the page can take the focus.
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('main'))), false, `Tab ${i + 1} stays out of the page`);
    }

    await page.keyboard.press('Escape');
    assert.equal(await page.locator('main').evaluate((el) => el.inert), false, 'closing frees it');
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true, 'and the focus goes back to the trigger');
    assert.deepEqual(phone.errors(), []);
  } finally {
    await phone.close();
  }
});

test('the markdown cheatsheet is a modal dialog and gives the focus back', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  const opener = page.locator('button.md-cheatsheet').first();
  assert.equal(await opener.evaluate((el) => el.tagName), 'BUTTON');

  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('dialog.md-cheatsheet-dialog').first();
  assert.equal(await dialog.evaluate((el) => el.matches(':modal')), true, 'opened modal');
  assert.equal(await dialog.evaluate((el) => el.contains(document.activeElement)), true, 'with the focus inside it');

  await page.keyboard.press('Escape');
  assert.equal(await dialog.evaluate((el) => el.open), false, 'Escape closes it');
  assert.equal(await opener.evaluate((el) => el === document.activeElement), true, 'and the focus is back on the button');

  await opener.click();
  await dialog.locator('.md-modal-close').click();
  assert.equal(await dialog.evaluate((el) => el.open), false, 'so does Close');

  // Write and Preview say which is showing.
  await page.locator('.md-tab[data-md-mode="preview"]').first().click();
  assert.equal(await page.locator('.md-tab[data-md-mode="preview"]').first().getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.md-tab[data-md-mode="write"]').first().getAttribute('aria-pressed'), 'false');
  assert.deepEqual(b.errors(), []);
});

test('a block moves one place up or down from its ⋯ menu', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E move ${Date.now()}`);
  await save(page);

  const types = () => page.$$eval('#blocks .block-item', (els) => els.map((e) => e.dataset.blockType));
  const item = (n) => page.locator('#blocks .block-item').nth(n);
  const menu = async (n, label) => {
    await item(n).locator('.block-menu-btn').click();
    await submitAndWait(page, item(n).locator(`.block-menu-wrap[open] button:text-is("${label}")`));
  };

  for (const type of ['video', 'content', 'quotes']) {
    await submitAndWait(page, page.locator(`button[name="block:add:${type}"]`));
  }
  assert.deepEqual(await types(), ['video', 'content', 'quotes']);

  // Each control on the row is named after its block, not "Block actions" thrice.
  assert.equal(await item(1).locator('.block-menu-btn').evaluate((el) =>
    el.getAttribute('aria-labelledby').split(' ').map((id) => document.getElementById(id).textContent.trim()).join(' ')),
  'Actions for Content block 2');

  await item(0).locator('.block-menu-btn').click();
  assert.equal(await item(0).locator('.block-menu-wrap[open] button:text-is("Move up")').count(), 0, 'the first has no Move up');
  await page.keyboard.press('Escape');

  await menu(1, 'Move up');
  assert.deepEqual(await types(), ['content', 'video', 'quotes']);
  await menu(0, 'Move down');
  assert.deepEqual(await types(), ['video', 'content', 'quotes']);
  await menu(1, 'Move down');
  assert.deepEqual(await types(), ['video', 'quotes', 'content']);

  await item(2).locator('.block-menu-btn').click();
  assert.equal(await item(2).locator('.block-menu-wrap[open] button:text-is("Move down")').count(), 0, 'the last has no Move down');
  assert.deepEqual(b.errors(), []);
});

test('the search box says how many results arrived', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news`);
  const input = page.locator('search-box input[name="q"]');
  const status = page.locator('search-box [role="status"]');

  await input.fill('saxophone');
  await page.locator('search-box a.global-search-row').first().waitFor();
  await page.waitForFunction(() => /\d+ results?$/.test(document.querySelector('search-box [role="status"]')?.textContent ?? ''));
  const shown = await page.locator('search-box a.global-search-row').count();
  assert.equal(await status.textContent(), shown === 1 ? '1 result' : `${shown} results`);
  assert.equal(await input.getAttribute('aria-expanded'), null, 'a searchbox, not a combobox');

  await input.fill('zzqqxxnothing');
  await page.waitForFunction(() => document.querySelector('search-box [role="status"]')?.textContent === 'No matches');
  assert.deepEqual(b.errors(), []);
});
