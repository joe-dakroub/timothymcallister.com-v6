// The reference picker and the markdown editor.
//
// The picker's rows are reordered by their grip — with a mouse, and with a
// finger through Chrome's own touch input, since a touch screen is the reason
// it no longer uses HTML5 drag and drop. The order and the pull-quote switch
// are checked after a save and a reload.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, drag, openBrowser, save, startCms, submitAndWait } from './harness.js';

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

const heroQuotes = (page) => page.locator('slug-picker:has(select[name="hero_image.quotes"])');
const chosen = (picker) => picker.locator('.slug-multi-list li').evaluateAll((lis) => lis.map((li) => li.dataset.value));

/** A touch drag, finger down on one element and up on a point of another. */
async function touchDrag(page, from, to, y) {
  const client = await page.context().newCDPSession(page);
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: b.x + b.width / 2, y: b.y + b.height * y };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (let i = 1; i <= 10; i++) {
    const p = { x: start.x + ((end.x - start.x) * i) / 10, y: start.y + ((end.y - start.y) * i) / 10 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

test('hero quotes: added, labelled, reordered by mouse and by touch, removed, and saved in order', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E quotes ${Date.now()}`);
  const picker = heroQuotes(page);
  const add = picker.locator('select.slug-multi-add');

  for (let i = 0; i < 3; i++) await add.selectOption({ index: 1 });
  const first = await chosen(picker);
  assert.equal(first.length, 3);
  assert.equal(await add.locator(`option[value="${first[0]}"]`).count(), 0, 'a chosen quote is no longer offered');

  // Each row names the quote as well as who said it.
  assert.equal(await picker.locator('.slug-multi-list li .slug-multi-hint').count(), 3);

  // Mouse: the last row to the top.
  await drag(page, picker.locator('.slug-multi-list li').nth(2).locator('.slug-multi-grip'), picker.locator('.slug-multi-list li').nth(0), { y: 0.2 });
  assert.deepEqual(await chosen(picker), [first[2], first[0], first[1]]);

  // Touch: the new top row to the bottom.
  await touchDrag(page, picker.locator('.slug-multi-list li').nth(0).locator('.slug-multi-grip'), picker.locator('.slug-multi-list li').nth(2), 0.8);
  assert.deepEqual(await chosen(picker), [first[0], first[1], first[2]], 'a finger reorders too');

  // Once more, so the saved order is not the order they were added in.
  await drag(page, picker.locator('.slug-multi-list li').nth(1).locator('.slug-multi-grip'), picker.locator('.slug-multi-list li').nth(0), { y: 0.2 });
  const order = await chosen(picker);
  assert.deepEqual(order, [first[1], first[0], first[2]]);

  // The hidden select is what submits, in the same order.
  const submitted = await page.evaluate(() => new FormData(document.getElementById('entry-form')).getAll('hero_image.quotes'));
  assert.deepEqual(submitted, order);

  await save(page);
  const id = page.url().match(/\/(\d+)\?saved$/)[1];
  await page.goto(`${BASE}/collections/pages/${id}`);
  assert.deepEqual(await chosen(heroQuotes(page)), order, 'saved in that order');

  await heroQuotes(page).locator('.slug-multi-list li').nth(1).locator('.slug-multi-remove').click();
  await save(page);
  await page.goto(`${BASE}/collections/pages/${id}`);
  assert.deepEqual(await chosen(heroQuotes(page)), [order[0], order[2]], 'the removed one is gone');
  assert.deepEqual(b.errors(), []);
});

test("a quotes block's pull-quote switch is saved with its row", async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E pull ${Date.now()}`);
  await save(page);
  await submitAndWait(page, page.locator('button[name="block:add:quotes"]'));
  const picker = page.locator('#blocks .block-item').first().locator('slug-picker');
  const add = picker.locator('select.slug-multi-add');
  await add.selectOption({ index: 1 });
  await add.selectOption({ index: 1 });
  const values = await chosen(picker);

  await picker.locator('.slug-multi-list li').nth(1).locator('.slug-multi-pull').click();
  await save(page);
  const id = page.url().match(/\/(\d+)\?saved$/)[1];
  await page.goto(`${BASE}/collections/pages/${id}`);
  await page.locator('#blocks .block-item').first().locator('.block-expand').click();
  const row = (n) => page.locator('#blocks .block-item').first().locator('slug-picker .slug-multi-list li').nth(n);
  assert.deepEqual(await chosen(page.locator('#blocks .block-item').first().locator('slug-picker')), values);
  assert.equal(await row(0).locator('.slug-multi-pull-input').isChecked(), false);
  assert.equal(await row(1).locator('.slug-multi-pull-input').isChecked(), true, 'the switch was saved');
  assert.deepEqual(b.errors(), []);
});

test('the markdown editor: bold, italic, link, the shortcut, preview and back', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  const editor = page.locator('markdown-editor').first();
  const area = editor.locator('textarea');

  const selectWord = (word) => area.evaluate((el, word) => {
    const at = el.value.indexOf(word);
    el.focus();
    el.setSelectionRange(at, at + word.length);
  }, word);

  await area.fill('one two three four');
  await selectWord('two');
  await editor.locator('[data-md-action="bold"]').click();
  assert.equal(await area.inputValue(), 'one **two** three four');

  await selectWord('three');
  await editor.locator('[data-md-action="italic"]').click();
  assert.match(await area.inputValue(), /one \*\*two\*\* [*_]three[*_] four/);

  await selectWord('four');
  await page.keyboard.press('ControlOrMeta+b');
  assert.match(await area.inputValue(), /\*\*four\*\*$/, 'the shortcut does what the button does');

  await selectWord('one');
  await editor.locator('[data-md-action="link"]').click();
  assert.match(await area.inputValue(), /^\[one\]\(/, 'a link wraps the selection');

  await editor.locator('[data-md-mode="preview"]').click();
  const preview = editor.locator('.md-preview, [data-md-preview]').first();
  await preview.locator('strong').first().waitFor();
  assert.match(await preview.innerHTML(), /<strong>two<\/strong>/);
  assert.equal(await area.isVisible(), false, 'the text area steps aside');

  await editor.locator('[data-md-mode="write"]').click();
  assert.equal(await area.isVisible(), true);
  assert.match(await area.inputValue(), /\*\*two\*\*/, 'the text is untouched');
  assert.deepEqual(b.errors(), []);
});
