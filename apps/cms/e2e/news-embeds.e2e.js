// Pictures and videos in a news entry's body: the editor's Image and Video
// buttons, its preview, and the media guard that now reads bodies too.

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

/** Uploads from the library's toolbar into a folder; returns the new key. */
async function upload(page, folder, file) {
  await page.goto(`${BASE}/media?folder=${folder}`);
  const keys = await page.$$eval('[data-key]', (els) => els.map((e) => e.dataset.key));
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    page.locator('form.media-upload input[type="file"]').setInputFiles(file),
  ]);
  const now = await page.$$eval('.media-gallery-tile[data-key]', (els) => els.map((e) => e.dataset.key));
  return now.find((k) => !keys.includes(k));
}

test('a news body takes a picture from the gallery and a video from a pasted link', async () => {
  const { page } = b;
  const key = await upload(page, 'news', tinyPng('news-embed'));
  assert.match(key, /^news\//);

  await page.goto(`${BASE}/collections/news/new`);
  await page.locator('#f-title').fill('A news entry with a picture');
  await page.locator('#f-date').fill('2026-11-06');
  const body = page.locator('#f-body');
  await body.fill('First paragraph.');
  await body.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));

  // Image opens the gallery; a choice is written where the caret was, on a
  // paragraph of its own, with the caret in the description's brackets.
  await page.locator('markdown-editor [data-md-action="image"]').click();
  const gallery = page.locator('markdown-editor dialog.media-gallery-modal');
  await gallery.waitFor({ state: 'visible' });
  await gallery.locator(`[data-key="${key}"]`).first().click();
  await gallery.locator('[data-select]').click();
  await gallery.waitFor({ state: 'hidden' });

  assert.equal(await body.inputValue(), `First paragraph.\n\n![](${key})`);
  // The focus comes back to the text when the dialog's `close` event runs.
  await page.waitForFunction(() => document.activeElement?.id === 'f-body');
  await page.keyboard.type('The quartet');
  assert.equal(await body.inputValue(), `First paragraph.\n\n![The quartet](${key})`);

  // Video puts an address on its own paragraph, selected, so a paste replaces it.
  await body.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
  await page.locator('markdown-editor [data-md-action="video"]').click();
  await page.keyboard.type('https://youtu.be/LyK8WoqHJj0');
  assert.equal(await body.inputValue(), `First paragraph.\n\n![The quartet](${key})\n\nhttps://youtu.be/LyK8WoqHJj0`);

  // The preview draws both, as pictures.
  await page.locator('markdown-editor .md-tab[data-md-mode="preview"]').click();
  await page.locator('.md-preview figure.md-embed').nth(1).waitFor();
  assert.equal(await page.locator('.md-preview figure.md-embed img').count(), 2);
  assert.equal(await page.locator('.md-preview figure.md-embed img').first().getAttribute('alt'), 'The quartet');

  await save(page);
  assert.match(await page.locator('#f-body').inputValue(), /!\[The quartet\]/);

  // In use by the body now, so the file cannot be deleted.
  const status = await page.evaluate(
    async (k) => (await fetch(`/api/media/${k}`, { method: 'DELETE' })).status,
    key,
  );
  assert.equal(status, 409, 'a picture in a body is a use');
  assert.deepEqual(b.errors().filter((e) => !e.startsWith('409 ')), []);
});

test('a body that does not take pictures has no Image or Video', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/performances/new`);
  assert.equal(await page.locator('markdown-editor [data-md-action="image"]').isVisible(), false);
  assert.equal(await page.locator('markdown-editor [data-md-action="video"]').isVisible(), false);
  assert.equal(await page.locator('markdown-editor media-browse').count(), 0);
  assert.deepEqual(b.errors(), []);
});
