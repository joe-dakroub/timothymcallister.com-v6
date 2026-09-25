// The media audit's fixes, in a real browser: the gallery dialog without
// invoker commands and without `closedby`, its name and its light dismiss;
// Upload in the Tab order; the tile menu's keyboard; a delete from a tile
// that keeps the count and the focus right and says a refusal on the page
// rather than in an `alert()`; choosing a file by keyboard; the upload status
// line; focus after Remove; the focal point by arrow keys on an uncropped
// preview; and an SVG stored as an attachment.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, openBrowser, save, startCms, tinyPng } from './harness.js';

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

/** Every `confirm()` is accepted; what each said is kept. */
function dialogs(page) {
  const said = [];
  const on = async (d) => { said.push(`${d.type()}: ${d.message()}`); await d.accept(); };
  page.on('dialog', on);
  return { said, off: () => page.off('dialog', on) };
}

/** Uploads from the library's toolbar into a folder; returns the new key. */
async function upload(page, folder, file) {
  await page.goto(`${BASE}/media?folder=${folder}`);
  const keys = await page.$$eval('[data-key]', (els) => els.map((e) => e.dataset.key));
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.locator('form.media-upload input[type="file"]').setInputFiles(file),
  ]);
  const now = await page.$$eval('.media-gallery-tile[data-key]', (els) => els.map((e) => e.dataset.key));
  const added = now.filter((k) => !keys.includes(k));
  assert.equal(added.length, 1, 'one new file in the folder');
  return added[0];
}

const focused = (page) => page.evaluate(() => {
  const el = /** @type {HTMLElement} */ (document.activeElement);
  return { tag: el?.tagName, text: el?.textContent?.trim() ?? '', key: el?.dataset?.key ?? '', cls: el?.className ?? '', label: el?.getAttribute('aria-label') ?? '' };
});

/**
 * A browser whose invoker commands and `closedby` are gone, as in Safari
 * before 26.2 or Firefox before 144. Deleting the properties is what the
 * gallery's feature tests read; Chrome would still run its native invoker, so
 * a listener on `window` — after the fallback's on `document` — cancels the
 * click's default, which is where the native command runs.
 */
async function withoutInvokers() {
  const old = await openBrowser();
  await old.page.context().addInitScript(() => {
    delete HTMLButtonElement.prototype.commandForElement;
    delete HTMLDialogElement.prototype.closedBy;
    window.addEventListener('click', (event) => {
      if (/** @type {Element} */ (event.target).closest?.('button[commandfor]')) event.preventDefault();
    });
  });
  return old;
}

test('the gallery opens and closes with no invoker commands, and is named by its heading', async () => {
  const old = await withoutInvokers();
  try {
    const { page } = old;
    await page.goto(`${BASE}/collections/recordings/new`);
    assert.equal(await page.evaluate(() => 'commandForElement' in HTMLButtonElement.prototype), false, 'the feature is gone');

    const field = page.locator('media-picker[name="media.album_artwork"]');
    const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
    const open = () => dialog.evaluate((d) => d.open);

    // Named by its heading.
    const labelledby = await dialog.getAttribute('aria-labelledby');
    assert.equal(await page.locator(`[id="${labelledby}"]`).textContent(), 'Choose from recording-images');

    await field.locator('button:has-text("Browse")').click();
    assert.equal(await open(), true, 'Browse opens it');
    await dialog.locator('button:has-text("Close")').click();
    assert.equal(await open(), false, 'Close closes it');

    await field.locator('button:has-text("Browse")').click();
    assert.equal(await open(), true);
    await dialog.locator('button:has-text("Cancel")').click();
    assert.equal(await open(), false, 'Cancel closes it');

    // A click on the backdrop, with no `closedby` for the browser to act on.
    await dialog.evaluate((d) => d.removeAttribute('closedby'));
    await field.locator('button:has-text("Browse")').click();
    assert.equal(await open(), true);
    await dialog.locator('.media-gallery-card').click({ position: { x: 20, y: 20 } });
    assert.equal(await open(), true, 'a click inside the card does not close it');
    await page.mouse.click(4, 4);
    assert.equal(await open(), false, 'a click on the backdrop does');
    assert.deepEqual(old.errors(), []);
  } finally {
    await old.close();
  }
});

test('a click on the backdrop closes the gallery natively too', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/recordings/new`);
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  assert.equal(await dialog.getAttribute('closedby'), 'any');
  await page.locator('media-picker[name="media.album_artwork"] button:has-text("Browse")').click();
  assert.equal(await dialog.evaluate((d) => d.open), true);
  await page.mouse.click(4, 4);
  assert.equal(await dialog.evaluate((d) => d.open), false);
  assert.deepEqual(b.errors(), []);
});

test('Upload is in the Tab order, in the library and in a gallery, with a visible ring', async () => {
  const { page } = b;
  await page.goto(`${BASE}/media?folder=uploads`);
  await page.locator('.media-gallery-toolbar input[type="search"]').focus();
  let reached = false;
  for (let i = 0; i < 6 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => document.activeElement?.matches('form.media-upload input[type="file"]') ?? false);
  }
  assert.ok(reached, 'Tab from the search box reaches the upload input');
  const ring = await page.locator('form.media-upload label').evaluate((l) => getComputedStyle(l).outlineStyle);
  assert.notEqual(ring, 'none', 'the label shows the focus ring');

  await page.goto(`${BASE}/collections/recordings/new`);
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await page.locator('media-picker[name="media.album_artwork"] button:has-text("Browse")').click();
  await dialog.locator('[data-search]').focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-gallery-upload')), true, 'the gallery Upload follows its search');
  assert.deepEqual(b.errors(), []);
});

test("an open ⋯ menu is above the rows after it, and not cut off by the list's box", async () => {
  const { page } = b;
  // Two files, so the first has a row after it for the menu to cover, and the
  // last has the bottom of the list's scroll box just under it.
  await upload(page, 'uploads', tinyPng('menu-over-1'));
  await upload(page, 'uploads', tinyPng('menu-over-2'));
  for (const [view, which] of [['table', 'first'], ['table', 'last'], ['grid', 'first'], ['grid', 'last']]) {
    await page.goto(`${BASE}/media?folder=uploads&view=${view}`);
    await page.locator('.media-tile-menu-wrap > summary')[which]().click();
    // The menu is placed on `toggle`, a task after the click, which is also
    // when its first action takes the focus. The summary has it before then.
    await page.waitForFunction(() => document.activeElement?.closest('.media-tile-menu-wrap[open] .media-tile-menu'));
    const missed = await page.evaluate(() => {
      const menu = /** @type {HTMLElement} */ (document.querySelector('.media-tile-menu-wrap[open] .media-tile-menu'));
      const r = menu.getBoundingClientRect();
      let count = 0;
      for (let y = r.top + 4; y < r.bottom - 4; y += 6) {
        for (let x = r.left + 4; x < r.right - 4; x += 6) {
          if (!menu.contains(document.elementFromPoint(x, y))) count += 1;
        }
      }
      return count;
    });
    assert.equal(missed, 0, `nothing covers or cuts off the ${which} menu in the ${view} view`);
  }
  assert.deepEqual(b.errors().filter((e) => !/\/thumb\/.*404|404.*\/thumb\//.test(e)), []);
});

test("a tile's ⋯ menu: first action focused, arrows, Home and End, Escape and Tab", async () => {
  const { page } = b;
  const key = await upload(page, 'uploads', tinyPng('menu-keys'));
  const cell = page.locator(`.media-gallery-cell:has([data-key="${key}"])`);
  const summary = cell.locator('summary');
  assert.equal(await summary.getAttribute('aria-label'), `More actions for ${key.split('/').pop()}`, 'named after its file');

  await summary.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Edit');
  const step = async (key, text) => {
    await page.keyboard.press(key);
    assert.equal((await focused(page)).text, text, `${key} goes to ${text}`);
  };
  await step('ArrowDown', 'Copy URL');
  await step('ArrowDown', 'Download');
  await step('End', 'Delete');
  await step('ArrowDown', 'Edit');
  await step('ArrowUp', 'Delete');
  await step('Home', 'Edit');

  await page.keyboard.press('Escape');
  assert.equal(await cell.locator('details').evaluate((d) => d.open), false, 'Escape closes it');
  assert.equal((await focused(page)).tag, 'SUMMARY', 'and returns to ⋯');

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Edit');
  await page.keyboard.press('Tab');
  assert.equal(await cell.locator('details').evaluate((d) => d.open), false, 'Tab closes it');
  assert.deepEqual(b.errors(), []);
});

test('a delete from a gallery tile leaves the selection, fixes the count and moves the focus on', async () => {
  const { page } = b;
  // Two, so there is a next file for the focus to go to.
  await upload(page, 'recording-images', tinyPng('gallery-stays'));
  const gone = await upload(page, 'recording-images', tinyPng('gallery-delete'));

  await page.goto(`${BASE}/collections/recordings/new`);
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await page.locator('media-picker[name="media.album_artwork"] button:has-text("Browse")').click();
  // The field's gallery keeps its search between openings, and an earlier test
  // may have left one that shows a single file.
  await dialog.locator('[data-search]').fill('');
  const tile = dialog.locator(`[data-key="${gone}"]`);
  await tile.click();
  const count = dialog.locator('[data-count]');
  assert.equal(await count.getAttribute('aria-live'), 'polite');
  const files = Number(/· (\d+) files/.exec(await count.textContent())[1]);
  assert.match(await count.textContent(), /^1 selected/);

  const d = dialogs(page);
  try {
    const cell = dialog.locator(`.media-gallery-cell:has([data-key="${gone}"])`);
    await cell.locator('summary').click();
    await cell.locator('[data-delete]').click();
    await cell.waitFor({ state: 'detached' });
    assert.equal(await count.textContent(), `0 selected · ${files - 1} files`, 'the count is right');
    const now = await focused(page);
    assert.match(now.cls, /media-gallery-tile/, 'the focus is on a tile');
    assert.notEqual(now.key, gone, 'the next one');
    assert.ok(d.said.every((s) => s.startsWith('confirm:')), `no alert: ${JSON.stringify(d.said)}`);
  } finally {
    d.off();
  }
  assert.deepEqual(b.errors(), []);
});

test('a file in use is refused on the library page, in its status line, not in an alert', async () => {
  const { page } = b;
  const used = await upload(page, 'recording-images', tinyPng('in-use'));
  await page.goto(`${BASE}/collections/recordings/new`);
  await page.locator('#f-title').fill(`E2E audit cover ${Date.now()}`);
  await page.locator('#f-date').fill('2024-01-02');
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await page.locator('media-picker[name="media.album_artwork"] button:has-text("Browse")').click();
  await dialog.locator(`[data-key="${used}"]`).click();
  await dialog.locator('[data-select]').click();
  await save(page);

  const d = dialogs(page);
  try {
    await page.goto(`${BASE}/media?folder=recording-images`);
    const cell = page.locator(`.media-gallery-cell:has([data-key="${used}"])`);
    await cell.locator('summary').click();
    await cell.locator('[data-delete]').click();
    const error = page.locator('[data-tile-status] .flash.err[role="alert"]');
    await error.waitFor();
    assert.match(await error.textContent(), /used by/i);
    assert.ok(d.said.every((s) => s.startsWith('confirm:')), `no alert: ${JSON.stringify(d.said)}`);
    assert.equal(await cell.count(), 1, 'the file stays');
  } finally {
    d.off();
  }
  assert.deepEqual(b.errors().filter((e) => !e.startsWith('409 ')), []);
});

test('a file is chosen by keyboard, in the grid and in the list', async () => {
  const { page } = b;
  const one = await upload(page, 'recording-images', tinyPng('keys-a'));
  const two = await upload(page, 'recording-images', tinyPng('keys-b'));

  await page.goto(`${BASE}/collections/recordings/new`);
  const field = page.locator('media-picker[name="media.album_artwork"]');
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await field.locator('button:has-text("Browse")').click();

  const tile = (key) => dialog.locator(`button.media-gallery-tile[data-key="${key}"]`);
  await tile(one).waitFor();
  await tile(one).focus();
  await page.keyboard.press('Space');
  assert.equal(await tile(one).getAttribute('aria-pressed'), 'true', 'Space presses a tile');
  await tile(two).focus();
  await page.keyboard.press('Enter');
  assert.equal(await tile(two).getAttribute('aria-pressed'), 'true', 'Enter presses another');
  assert.equal(await tile(one).getAttribute('aria-pressed'), 'false', 'and a single field holds one');

  await dialog.locator('[data-view="table"]').click();
  const check = (key) => dialog.locator(`tr[data-key="${key}"] button.media-gallery-check`);
  await check(one).waitFor();
  assert.equal(await dialog.locator('tr[aria-pressed]').count(), 0, 'a row carries no state of its own');
  assert.equal(await check(two).getAttribute('aria-pressed'), 'true', 'the list keeps the choice');
  await check(one).focus();
  await page.keyboard.press('Space');
  assert.equal(await check(one).getAttribute('aria-pressed'), 'true');
  assert.equal(await check(two).getAttribute('aria-pressed'), 'false');

  await dialog.locator('[data-select]').click();
  assert.equal(await field.locator('input[name="media.album_artwork"]').inputValue(), one);
  assert.deepEqual(b.errors(), []);
});

test('the gallery shows a spinner while it loads', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/recordings/new`);
  const fragment = (/** @type {URL} */ url) => url.pathname === '/media' && url.searchParams.get('fragment') === 'grid';
  await page.route(fragment, async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await page.locator('media-picker[name="media.album_artwork"] button:has-text("Browse")').click();
  await dialog.locator('progress[aria-label="Loading"]').waitFor();
  await dialog.locator('[data-key]').first().waitFor();
  assert.equal(await dialog.locator('progress').count(), 0, 'and takes it away after');
  await page.unroute(fragment);
  assert.deepEqual(b.errors(), []);
});

test("a field's upload says what it did in a status line, and an error stays", async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/recordings/new`);
  const field = page.locator('media-picker[name="media.album_artwork"]');
  const status = field.locator('[role="status"][data-status]');
  assert.equal(await field.locator('[data-upload]').getAttribute('role'), 'button');

  await field.locator('[data-upload-input]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await page.waitForFunction(() => /\.txt/.test(document.querySelector('media-picker [data-status]')?.textContent ?? ''));
  await page.waitForTimeout(6500);
  assert.match(await status.textContent(), /\.txt/, 'still said after six seconds');
  assert.equal(await field.locator('[data-upload]').count(), 1, 'and the Upload control is still there');

  // The next thing done in the field clears it.
  await field.locator('.media-widget-actions').click({ position: { x: 1, y: 1 } });
  assert.equal(await status.textContent(), '');
  b.errors();
});

test('Remove names its file, and the focus goes back to Browse', async () => {
  const { page } = b;
  const key = await upload(page, 'recording-images', tinyPng('remove'));
  await page.goto(`${BASE}/collections/recordings/new`);
  const field = page.locator('media-picker[name="media.album_artwork"]');
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');
  await field.locator('button:has-text("Browse")').click();
  await dialog.locator(`[data-key="${key}"]`).click();
  await dialog.locator('[data-select]').click();

  const remove = field.locator('[data-remove]');
  assert.equal(await remove.getAttribute('aria-label'), `Remove ${key.split('/').pop()}`);
  await remove.focus();
  await page.keyboard.press('Enter');
  const now = await focused(page);
  assert.equal(now.tag, 'BUTTON');
  assert.match(now.text, /Browse/);
  assert.deepEqual(b.errors(), []);
});

test('the focal point moves by arrow keys, on a preview that is not a crop', async () => {
  const { page } = b;
  const key = await upload(page, 'hero-images', tinyPng('focal-keys'));
  await page.goto(`${BASE}/media/${key}`);

  const src = await page.locator('focal-point img').getAttribute('src');
  assert.doesNotMatch(src, /gravity=|fit=cover|height=/, `uncropped: ${src}`);

  const marker = page.locator('focal-point [role="slider"]');
  const value = page.locator('focal-point input[name="focal_point"]');
  await marker.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await value.inputValue(), '52% 50%', 'right by 1% each');
  await page.keyboard.press('Shift+ArrowDown');
  assert.equal(await value.inputValue(), '52% 60%', 'down by 10% with Shift');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowUp');
  assert.equal(await value.inputValue(), '42% 59%');
  assert.match(await marker.getAttribute('aria-valuetext'), /42%.*59%/, 'and says where it is');
  assert.equal(await page.locator('focal-point [data-x]').textContent(), '42%');

  await page.locator('[data-reset]').click();
  assert.equal(await value.inputValue(), '50% 50%');
  assert.deepEqual(b.errors(), []);
});

test('the preview helper asks the resizer for the whole picture', async () => {
  process.env.IMAGE_RESIZE_BASE = 'https://media.example/cdn-cgi/image/';
  try {
    const { previewUrl } = await import('../app/lib/media.js');
    const url = previewUrl('hero-images/a.jpg');
    assert.equal(url, 'https://media.example/cdn-cgi/image/fit=scale-down,format=auto,quality=85,width=1280/hero-images/a.jpg');
  } finally {
    delete process.env.IMAGE_RESIZE_BASE;
  }
});

test('an SVG is stored as an attachment, and the media responses carry nosniff', async () => {
  const { page } = b;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>';
  const res = await page.request.post(`${BASE}/api/upload`, {
    headers: { origin: BASE },
    multipart: { folder: 'uploads', file: { name: 'mark.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) } },
  });
  assert.equal(res.status(), 200, await res.text());
  assert.equal(res.headers()['x-content-type-options'], 'nosniff', 'the upload answer');
  const { key } = await res.json();
  assert.match(key, /^uploads\/.+\.svg$/);

  // Read back from Miniflare's bucket: with no media zone, /thumb/ serves the
  // stored object with its stored metadata.
  const stored = await page.request.get(`${BASE}/thumb/${key}`);
  assert.equal(stored.status(), 200);
  assert.equal(stored.headers()['content-type'], 'image/svg+xml');
  assert.equal(stored.headers()['content-disposition'], 'attachment');
  assert.equal(stored.headers()['x-content-type-options'], 'nosniff');

  // A raster image is not an attachment.
  const png = await upload(page, 'uploads', tinyPng('not-attachment'));
  const plain = await page.request.get(`${BASE}/thumb/${png}`);
  assert.equal(plain.headers()['content-disposition'], undefined);

  const gone = await page.request.delete(`${BASE}/api/media/${key}`, { headers: { origin: BASE } });
  assert.equal(gone.status(), 200);
  assert.equal(gone.headers()['x-content-type-options'], 'nosniff', 'the delete answer');
  b.errors();
});
