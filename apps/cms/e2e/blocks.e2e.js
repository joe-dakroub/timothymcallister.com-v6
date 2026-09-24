// A page's blocks, driven the way an editor drives them: add one of each type,
// fill every one, save and read it all back; then the ⋯ menu, the keyboard in
// it, the collapse, and a drag by the grip.
//
// What a block holds is compared as the form would submit it — `FormData` over
// the editor, keyed without the block's index — so a reference list, a media key
// or a file row that the save drops or reorders fails here.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, acceptNextDialog, drag, openBrowser, save, startCms, submitAndWait, tinyPng } from './harness.js';

let stop;
let b;
let id;
before(async () => {
  stop = await startCms();
  b = await openBrowser();
});
after(async () => {
  await b?.close();
  await stop?.();
});

const item = (page, n) => page.locator('#blocks .block-item').nth(n);
const types = (page) => page.$$eval('#blocks .block-item', (els) => els.map((e) => e.dataset.blockType));

/** Each block as it would be submitted: its fields without the index, in order. */
const submitted = (page) =>
  page.evaluate(() => {
    const out = [];
    for (const [key, value] of new FormData(document.getElementById('entry-form'))) {
      const m = /^blocks\[(\d+)\]\.(.+)$/.exec(key);
      if (!m || m[2] === 'legacy_id') continue;
      (out[Number(m[1])] ??= []).push([m[2].replace(/\[\d+\]/g, '[]'), String(value)]);
    }
    return out;
  });

async function expand(page, n) {
  const row = item(page, n);
  if (!(await row.evaluate((e) => e.classList.contains('is-open')))) await row.locator('.block-expand').click();
}

/** Adds two choices through a slug-picker's own "Add …" select. */
async function pickTwo(scope) {
  const add = scope.locator('slug-picker select:not([name])');
  const count = await add.locator('option').count();
  assert.ok(count > 2, 'the picker has options to add');
  await add.selectOption({ index: 1 });
  await add.selectOption({ index: 1 });
  assert.equal(await scope.locator('slug-picker li').count(), 2, 'two chosen');
}

test('one block of every type: added, filled, saved and read back', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E blocks ${Date.now()}`);
  await save(page);
  id = page.url().match(/\/(\d+)\?saved$/)[1];

  const all = await page.$$eval('button[name^="block:add:"]', (bs) => bs.map((x) => x.name.slice('block:add:'.length)));
  assert.equal(all.length, 10, 'ten block types on offer');

  for (const [n, type] of all.entries()) {
    await submitAndWait(page, page.locator(`button[name="block:add:${type}"]`));
    // The block just added comes back open, and only that one. (The page takes
    // `?block=` back out of the address once it has read it.)
    assert.deepEqual(await page.$$eval('#blocks .block-item.is-open', (e) => e.map((x) => x.dataset.index)), [String(n)]);
    assert.equal(await page.locator('.flash.ok').count(), 0, 'a block step is not "Saved."');
  }
  assert.deepEqual(await types(page), all);

  for (const [n, type] of all.entries()) {
    await expand(page, n);
    const block = item(page, n);
    switch (type) {
      case 'content':
        await block.locator('textarea').fill('A **content** block.');
        break;
      case 'video':
        await block.locator('input[type="text"]').fill('https://www.youtube-nocookie.com/embed/aKI4---bikg');
        // One block switched off, so a save that drops the flag is caught.
        await block.locator('input[name$=".enabled"]').setChecked(false, { force: true });
        break;
      case 'live_excerpts':
        await block.locator('media-picker [data-upload-input]').setInputFiles(tinyPng('excerpts'));
        // `input`: the <media-picker> element carries the name too.
        await page.waitForFunction((n) => document.querySelector(`input[name="blocks[${n}].image"]`).value.endsWith('.png'), n);
        await pickTwo(block);
        break;
      case 'photo_downloads': {
        await block.locator('media-multi [data-upload-input]').setInputFiles([tinyPng('photo-a'), tinyPng('photo-b')]);
        await block.locator('media-multi .media-widget-item').nth(1).waitFor();
        break;
      }
      case 'file_downloads': {
        await block.locator('file-rows button:has-text("+ Add file")').click();
        const dialog = block.locator('file-rows li').last().locator('dialog');
        // The local bucket starts empty: the file is uploaded from the gallery.
        await dialog.locator('[data-gallery-upload]').setInputFiles(tinyPng('file'));
        await dialog.locator('[data-key]').first().waitFor();
        await dialog.locator('[data-key]').first().click();
        await dialog.locator('[data-select]').click();
        assert.equal(await block.locator('file-rows li').count(), 1, 'a file row was added');
        break;
      }
      default:
        await pickTwo(block);
    }
  }

  const before = await submitted(page);
  await save(page);
  await page.goto(`${BASE}/collections/pages/${id}`);
  assert.deepEqual(await submitted(page), before, 'every block comes back as it was saved');
  assert.equal(await item(page, 2).locator('input[name$=".enabled"]').isChecked(), false, 'the disabled block stays off');

  // Collapsed on a fresh load, and the toggle says which way it is.
  assert.equal(await page.locator('#blocks .block-item.is-open').count(), 0);
  const toggle = item(page, 0).locator('.block-expand');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await item(page, 0).locator('.block-body').isVisible(), true);
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await item(page, 0).locator('.block-body').isVisible(), false);

  assert.deepEqual(b.errors(), []);
});

test('the ⋯ menu: duplicate, move to bottom, move to top, delete', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/${id}`);
  const original = await types(page);
  const data = await submitted(page);

  const menu = async (n, label) => {
    await item(page, n).locator('.block-menu-btn').click();
    await submitAndWait(page, item(page, n).locator(`.block-menu-wrap[open] button:has-text("${label}")`));
  };

  await menu(1, 'Duplicate');
  assert.deepEqual(await types(page), [original[0], original[1], ...original.slice(1)]);
  const copy = await submitted(page);
  assert.deepEqual(copy[2], copy[1], 'the copy carries everything the original does');
  assert.deepEqual(await page.$$eval('#blocks .block-item.is-open', (e) => e.map((x) => x.dataset.index)), ['2'], 'and comes back open');

  await menu(0, 'Move to bottom');
  assert.equal((await types(page)).at(-1), original[0]);

  await menu((await types(page)).length - 1, 'Move to top');
  assert.equal((await types(page))[0], original[0]);

  const asked = acceptNextDialog(page);
  await menu(2, 'Delete');
  assert.equal(await asked, 'Delete this block?');
  assert.deepEqual(await types(page), original);
  assert.deepEqual(await submitted(page), data, 'back where it started');

  assert.deepEqual(b.errors(), []);
});

test('the ⋯ menu works from the keyboard', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/${id}`);
  // A middle block, where every action applies: the first has "Move to top"
  // disabled, and the arrows rightly skip it.
  const button = item(page, 1).locator('.block-menu-btn');
  await button.focus();
  await page.keyboard.press('Enter');
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
  // The menu takes the focus on `toggle`, which fires a task after the key.
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Duplicate');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'Move to top');
  await page.keyboard.press('End');
  assert.equal(await focused(), 'Delete');
  await page.keyboard.press('Home');
  assert.equal(await focused(), 'Duplicate');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.block-menu-wrap[open]').count(), 0, 'Escape closes it');
  assert.equal(await button.evaluate((el) => el === document.activeElement), true, 'and gives focus back');

  // A click anywhere else closes it too.
  await button.click();
  await page.locator('#f-title').click();
  assert.equal(await page.locator('.block-menu-wrap[open]').count(), 0);
});

test('a block is dragged into place by its grip, and the order is saved', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/${id}`);
  const original = await types(page);
  const last = original.length - 1;

  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    drag(page, item(page, last).locator('.block-grip'), item(page, 0).locator('.block-row'), { y: 0.15 }),
  ]);
  assert.deepEqual(await types(page), [original[last], ...original.slice(0, last)]);

  await page.goto(`${BASE}/collections/pages/${id}`);
  assert.deepEqual(await types(page), [original[last], ...original.slice(0, last)], 'still there after a reload');

  // And back, dropped below the last row.
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    drag(page, item(page, 0).locator('.block-grip'), item(page, last).locator('.block-row'), { y: 0.85 }),
  ]);
  assert.deepEqual(await types(page), original);
  assert.deepEqual(b.errors(), []);
});

test('a file row and a photo are removed by their own ✕', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/${id}`);
  const at = (await types(page)).indexOf('photo_downloads');
  await expand(page, at);
  const photos = item(page, at).locator('media-multi');
  await photos.locator('.media-widget-item').first().locator('[data-remove]').click();
  assert.equal(await photos.locator('.media-widget-item').count(), 1);

  const fat = (await types(page)).indexOf('file_downloads');
  await expand(page, fat);
  await item(page, fat).locator('file-rows li').first().locator('button[aria-label^="Remove"], .file-list-remove').first().click();
  assert.equal(await item(page, fat).locator('file-rows li').count(), 0);

  await save(page);
  await page.goto(`${BASE}/collections/pages/${id}`);
  const data = await submitted(page);
  assert.equal(data[at].filter(([k]) => k.startsWith('rows')).length, 1, 'one photo left');
  assert.equal((data[fat] ?? []).filter(([k]) => k.startsWith('files')).length, 0, 'no files left');
  assert.deepEqual(b.errors(), []);
});
