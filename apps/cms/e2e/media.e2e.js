// The media library and the media fields, against Miniflare's local bucket —
// which starts empty, so every file here is one this suite uploaded.
//
// Upload, search, the two views, the tile's ⋯ menu (Copy URL, Download, Edit,
// Delete), the asset page (alt text, credit, focal point, delete), and a field's
// own gallery: Browse, choose, Cancel, Select, remove, upload and drop.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

/** Every dialog is accepted; what each said is kept. */
function dialogs(page) {
  const said = [];
  const on = async (d) => { said.push(d.message()); await d.accept(); };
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

test('an upload from the library lands in its folder, and search and the two views find it', async () => {
  const { page } = b;
  const key = await upload(page, 'uploads', tinyPng('library'));
  assert.match(key, /^uploads\/[0-9a-f-]{36}\.png$/, 'named by a fresh UUID, not by the file');
  assert.match(await page.locator('.flash.ok').textContent(), /^Uploaded /);

  const name = key.split('/').pop();
  await page.goto(`${BASE}/media?folder=uploads&q=${name.slice(0, 8)}`);
  assert.equal(await page.locator(`.media-gallery-tile[data-key="${key}"]`).count(), 1, 'search finds it');
  await page.goto(`${BASE}/media?folder=uploads&q=nothing-is-called-this`);
  assert.equal(await page.locator('.empty-state').count(), 1);

  await page.goto(`${BASE}/media?folder=uploads`);
  await page.locator('a[aria-label="Table view"]').click();
  await page.locator('table.media-gallery-table').waitFor();
  assert.equal(await page.locator(`tr[data-key="${key}"]`).count(), 1, 'the list view shows it');
  await page.locator('a[aria-label="Grid view"]').click();
  await page.locator('.media-gallery-grid').waitFor();

  // Its thumbnail loads — from the bucket, since no media zone is configured.
  const src = await page.locator(`.media-gallery-tile[data-key="${key}"] img`).getAttribute('src');
  assert.equal((await page.request.get(BASE + src)).status(), 200);
  assert.deepEqual(b.errors(), []);
});

test('a file type the bucket will not take is refused, and says so', async () => {
  const { page } = b;
  await page.goto(`${BASE}/media?folder=uploads`);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.locator('form.media-upload input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }),
  ]);
  assert.match(await page.locator('.flash.err').textContent(), /\.txt/);
  b.errors();
});

test("a tile's ⋯ menu: copy the URL, download, edit, and one menu at a time", async () => {
  const { page } = b;
  const key = await upload(page, 'uploads', tinyPng('menu'));
  const cell = page.locator(`.media-gallery-cell:has([data-key="${key}"])`);

  await cell.locator('.media-tile-menu-btn').click();
  await cell.locator('[data-copy]').click();
  const url = await cell.locator('[data-copy]').getAttribute('data-copy');
  // The whole URL, so it can be pasted anywhere.
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), new URL(url, BASE).href, 'the URL is on the clipboard');

  await cell.locator('.media-tile-menu-btn').click();
  const download = cell.locator('a[download]');
  assert.equal(await download.getAttribute('href'), url);

  // Opening a second menu closes the first; Escape closes the second.
  const other = page.locator(`.media-gallery-cell:not(:has([data-key="${key}"]))`).first();
  await other.locator('.media-tile-menu-btn').click();
  await cell.locator('.media-tile-menu-btn').click();
  assert.equal(await page.locator('.media-tile-menu-wrap[open]').count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.media-tile-menu-wrap[open]').count(), 0);

  await cell.locator('.media-tile-menu-btn').click();
  await Promise.all([page.waitForURL(`${BASE}/media/${key}`), cell.locator('a:has-text("Edit")').click()]);
  assert.deepEqual(b.errors(), []);
});

test('the asset page: alt text, credit and focal point are saved; Reset to center', async () => {
  const { page } = b;
  const key = await upload(page, 'hero-images', tinyPng('asset'));
  await page.goto(`${BASE}/media/${key}`);

  await page.locator('input[name="alt"]').fill('An e2e test image');
  await page.locator('input[name="attribution"]').fill('E2E Photographer');
  const image = page.locator('focal-point img');
  // The picker takes the picture's own shape now, so it has none until the
  // picture arrives.
  await image.evaluate((img) => img.complete || new Promise((done) => img.addEventListener('load', done, { once: true })));
  const box = await image.boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
  assert.equal(await page.locator('focal-point input').inputValue(), '25% 75%');
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('form.asset-meta button[type="submit"]').click()]);

  await page.goto(`${BASE}/media/${key}`);
  assert.equal(await page.locator('input[name="alt"]').inputValue(), 'An e2e test image');
  assert.equal(await page.locator('input[name="attribution"]').inputValue(), 'E2E Photographer');
  assert.equal(await page.locator('focal-point input').inputValue(), '25% 75%');

  await page.locator('[data-reset]').click();
  assert.equal(await page.locator('focal-point input').inputValue(), '50% 50%');
  assert.deepEqual(b.errors(), []);
});

test('a file nothing uses is deleted from its tile and from its page', async () => {
  const { page } = b;
  const d = dialogs(page);
  try {
    const one = await upload(page, 'uploads', tinyPng('delete-tile'));
    const cell = page.locator(`.media-gallery-cell:has([data-key="${one}"])`);
    await cell.locator('.media-tile-menu-btn').click();
    await cell.locator('[data-delete]').click();
    await cell.waitFor({ state: 'detached' });
    assert.equal((await page.request.get(`${BASE}/media/${one}`)).status(), 404, 'gone: its page is a 404');

    const two = await upload(page, 'uploads', tinyPng('delete-page'));
    await page.goto(`${BASE}/media/${two}`);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('button:has-text("Delete file")').click()]);
    assert.match(d.said.at(-1), /^Delete .+\? This cannot be undone\.$/);
    assert.equal((await page.request.get(`${BASE}/media/${two}`)).status(), 404);
  } finally {
    d.off();
  }
  assert.deepEqual(b.errors(), []);
});

test('a media field: Browse, choose, Cancel, Select, remove — and a file in use cannot be deleted', async () => {
  const { page } = b;
  const first = await upload(page, 'recording-images', tinyPng('cover-a'));
  const second = await upload(page, 'recording-images', tinyPng('cover-b'));

  await page.goto(`${BASE}/collections/recordings/new`);
  await page.locator('#f-title').fill(`E2E cover ${Date.now()}`);
  await page.locator('#f-date').fill('2024-01-02');
  const field = page.locator('media-picker[name="media.album_artwork"]');
  const value = field.locator('input[name="media.album_artwork"]');
  const dialog = page.locator('dialog[id="pick-media.album_artwork"]');

  await field.locator('button:has-text("Browse")').click();
  await dialog.locator(`[data-key="${first}"]`).click();
  await dialog.locator('button:has-text("Cancel")').click();
  assert.equal(await value.inputValue(), '', 'Cancel writes nothing');

  await field.locator('button:has-text("Browse")').click();
  await dialog.locator('[data-search]').fill(second.split('/').pop().slice(0, 8));
  assert.equal(await dialog.locator('.media-gallery-cell:not([hidden])').count(), 1, 'the gallery search narrows it');
  await dialog.locator(`[data-key="${second}"]`).click();
  await dialog.locator('[data-select]').click();
  assert.equal(await value.inputValue(), second, 'Select writes the key');
  assert.equal(await field.locator('.media-widget-item').count(), 1, 'and draws it');

  await field.locator('[data-remove]').click();
  assert.equal(await value.inputValue(), '', '✕ clears it');

  // The gallery keeps its search between openings, in the box where it shows.
  await field.locator('button:has-text("Browse")').click();
  await dialog.locator('[data-search]').fill('');
  await dialog.locator(`[data-key="${first}"]`).click();
  await dialog.locator('[data-select]').click();
  await save(page);
  assert.equal(await page.locator('input[name="media.album_artwork"]').inputValue(), first, 'saved');

  // In use now: the tile refuses to delete it, and says by how many.
  const d = dialogs(page);
  try {
    await page.goto(`${BASE}/media?folder=recording-images`);
    const cell = page.locator(`.media-gallery-cell:has([data-key="${first}"])`);
    await cell.locator('.media-tile-menu-btn').click();
    await cell.locator('[data-delete]').click();
    await page.waitForTimeout(500);
    // In the status line under the flashes, not an alert: an alert took focus
    // away and left nothing on the page to read again.
    const refusal = page.locator('[data-tile-status] .flash.err');
    await refusal.waitFor();
    assert.match(await refusal.innerText(), /use/i, 'the refusal is said');
    assert.equal(await cell.count(), 1, 'and the file stays');
  } finally {
    d.off();
  }
  // The refusal is a 409 by design.
  assert.deepEqual(b.errors().filter((e) => !e.startsWith('409 ')), []);
});

test('a media field takes an upload from its own link and a file dropped on it', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/recordings/new`);
  const field = page.locator('media-picker[name="media.album_artwork"]');
  const value = field.locator('input[name="media.album_artwork"]');

  await field.locator('[data-upload-input]').setInputFiles(tinyPng('field-upload'));
  await page.waitForFunction(() => /^recording-images\/.+\.png$/.test(document.querySelector('input[name="media.album_artwork"]').value));

  // A drop, with a real File in the DataTransfer.
  const before = await value.inputValue();
  const bytes = [...readFileSync(tinyPng('field-drop'))];
  await field.locator('.media-widget').evaluate((widget, bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' }));
    widget.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    widget.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await page.waitForFunction((before) => {
    const v = document.querySelector('input[name="media.album_artwork"]').value;
    return v !== before && v.endsWith('.png');
  }, before);
  assert.deepEqual(b.errors(), []);
});
