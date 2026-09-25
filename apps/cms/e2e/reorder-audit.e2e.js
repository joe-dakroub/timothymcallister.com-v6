// Reordering without a mouse, and what the focus does around it.
//
// Every list that reorders — the page tree, the reference picker's chips, a
// file block's rows — has a grip that is a real button: a pointer drags it and
// the arrow keys move its row. These press the keys, check the focus stays on
// the grip that moved, and check what was saved after a reload. A file row also
// moves by touch, since it no longer uses HTML5 drag and drop, and Escape ends a
// block drag with nothing moved.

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

/** The tree as saved: each row's id and parent, in order. */
async function tree(page) {
  await page.goto(`${BASE}/pages`);
  return page.$$eval('.page-tree-row', (rows) =>
    rows.map((r) => ({ id: r.dataset.id, parent: r.dataset.parent ?? '', home: 'home' in r.dataset })),
  );
}

/** The top-level pages after Home, in order. */
const topLevel = (rows) => rows.filter((r) => !r.home && r.parent === '');

/** What has the focus, as the id of the tree row it is in and its class. */
const focusedRow = (page) =>
  page.evaluate(() => ({
    id: document.activeElement?.closest('.page-tree-row')?.dataset.id,
    handle: document.activeElement?.classList.contains('drag-handle'),
  }));

/** Presses a key on a page's handle and waits for the tree to say it saved. */
async function keyMove(page, id, key) {
  const handle = page.locator(`.page-tree-row[data-id="${id}"] .drag-handle`);
  await handle.focus();
  const saved = page.waitForResponse((r) => r.url().includes('/pages?fragment=tree') && r.request().method() === 'POST');
  await page.keyboard.press(key);
  assert.equal((await saved).status(), 200, 'the move was saved');
  await page.waitForFunction(() => document.getElementById('tree-status')?.dataset.kind === 'ok');
}

test('the tree: a handle is a named button, and only a toggle says whether it is open', async () => {
  const { page } = b;
  const rows = await tree(page);
  const id = topLevel(rows)[0].id;
  const handle = page.locator(`.page-tree-row[data-id="${id}"] .drag-handle`);

  assert.equal(await handle.evaluate((el) => el.tagName), 'BUTTON');
  assert.match(await handle.getAttribute('aria-label'), /^Move \S/);
  assert.match(await page.locator(`#${await handle.getAttribute('aria-describedby')}`).textContent(), /arrow keys/);
  assert.equal(await page.locator('.page-tree-row[aria-expanded]').count(), 0, 'no row carries aria-expanded');
  assert.equal(
    await page.locator('.page-tree-toggle[aria-expanded]').count(),
    await page.locator('.page-tree-toggle').count(),
    'every toggle does',
  );
  assert.equal(await page.locator('.toolbar h1').textContent(), 'Pages');
  assert.deepEqual(b.errors(), []);
});

test('the tree: arrow keys move a page up, into the page above, and out again, and each move is saved', async () => {
  const { page } = b;
  const rows = await tree(page);
  const leaves = topLevel(rows).filter((t) => !rows.some((r) => r.parent === t.id));
  // Two top-level leaves next to each other, so up swaps them and right nests
  // one in the other.
  const top = topLevel(rows);
  const i = top.findIndex((t, n) => n > 0 && leaves.includes(t) && leaves.includes(top[n - 1]));
  assert.ok(i > 0, 'two adjacent top-level pages with no children');
  const [above, mover] = [top[i - 1], top[i]];

  // Up: the two swap.
  await keyMove(page, mover.id, 'ArrowUp');
  assert.deepEqual(await focusedRow(page), { id: mover.id, handle: true }, 'the focus stays on the handle that moved');
  assert.match(await page.locator('#tree-status').textContent(), new RegExp(`moved to position ${i} of \\d+ under Home`));
  let now = topLevel(await tree(page));
  assert.deepEqual([now[i - 1].id, now[i].id], [mover.id, above.id], 'saved in the new order');

  // Down: back again.
  await keyMove(page, mover.id, 'ArrowDown');
  now = topLevel(await tree(page));
  assert.deepEqual([now[i - 1].id, now[i].id], [above.id, mover.id]);

  // Right: inside the page above.
  await keyMove(page, mover.id, 'ArrowRight');
  assert.deepEqual(await focusedRow(page), { id: mover.id, handle: true });
  let all = await tree(page);
  assert.equal(all.find((r) => r.id === mover.id).parent, above.id, 'nested under the page above');

  // Left: out again, straight after it.
  await keyMove(page, mover.id, 'ArrowLeft');
  all = await tree(page);
  now = topLevel(all);
  assert.equal(all.find((r) => r.id === mover.id).parent, '', 'top level again');
  assert.equal(now[now.findIndex((r) => r.id === above.id) + 1].id, mover.id, 'just after the page it was in');
  assert.deepEqual(b.errors(), []);
});

test('the tree: the first page says so rather than moving above Home', async () => {
  const { page } = b;
  const rows = await tree(page);
  const first = topLevel(rows)[0];
  await page.locator(`.page-tree-row[data-id="${first.id}"] .drag-handle`).focus();
  await page.keyboard.press('ArrowUp');
  assert.match(await page.locator('#tree-status').textContent(), /already first under Home/);
  await page.keyboard.press('ArrowLeft');
  assert.match(await page.locator('#tree-status').textContent(), /already at the top level/);
  assert.deepEqual(await tree(page), rows, 'nothing moved');
  assert.deepEqual(b.errors(), []);
});

const heroQuotes = (page) => page.locator('slug-picker:has(select[name="hero_image.quotes"])');
const chosen = (picker) => picker.locator('.slug-multi-list li').evaluateAll((lis) => lis.map((li) => li.dataset.value));
const focused = (page) =>
  page.evaluate(() => ({
    value: document.activeElement?.closest('li')?.dataset.value,
    className: document.activeElement?.className,
  }));

/** A new page with `n` hero quotes chosen. */
async function newPageWithQuotes(page, n) {
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E reorder ${Date.now()}`);
  const add = heroQuotes(page).locator('select.slug-multi-add');
  for (let i = 0; i < n; i++) await add.selectOption({ index: 1 });
  return heroQuotes(page);
}

test('hero quotes: the arrow keys reorder by the grip, the focus stays on it, and the order is saved', async () => {
  const { page } = b;
  const picker = await newPageWithQuotes(page, 3);
  const first = await chosen(picker);

  const grip = picker.locator('.slug-multi-list li').nth(0).locator('.slug-multi-grip');
  assert.equal(await grip.evaluate((el) => el.tagName), 'BUTTON');
  assert.match(await grip.getAttribute('aria-label'), /^Move \S/);

  await grip.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const order = [first[1], first[2], first[0]];
  assert.deepEqual(await chosen(picker), order);
  assert.deepEqual(await focused(page), { value: first[0], className: 'slug-multi-grip' }, 'the focus moved with the row');
  assert.match(await picker.locator('[role="status"]').textContent(), /moved to position 3 of 3/);

  await page.keyboard.press('ArrowUp');
  const saved = [first[1], first[0], first[2]];
  assert.deepEqual(await chosen(picker), saved);

  await save(page);
  const id = page.url().match(/\/(\d+)\?saved$/)[1];
  await page.goto(`${BASE}/collections/pages/${id}`);
  assert.deepEqual(await chosen(heroQuotes(page)), saved, 'saved in that order');
  assert.deepEqual(b.errors(), []);
});

test('hero quotes: each control names its row, and the field label names the add-select', async () => {
  const { page } = b;
  const picker = await newPageWithQuotes(page, 2);
  const row = picker.locator('.slug-multi-list li').nth(0);
  const title = (await row.locator('.slug-multi-label').evaluate((el) => el.firstChild.textContent)).trim();

  assert.equal(await row.locator('.slug-multi-remove').getAttribute('aria-label'), `Remove ${title}`);
  assert.equal(await row.locator('.slug-multi-edit').getAttribute('aria-label'), `Edit ${title} (opens in a new tab)`);
  const labelFor = await page.evaluate(() =>
    [...document.querySelectorAll('label')].find((l) => document.getElementById(l.htmlFor)?.matches('.slug-multi-add'))?.htmlFor,
  );
  assert.ok(labelFor, 'a label names the add-select');
  assert.equal(await picker.locator('select.slug-multi-add').getAttribute('id'), labelFor);
  assert.deepEqual(b.errors(), []);
});

test('hero quotes: after Remove the focus goes to the next row, then the one before, then the add-select', async () => {
  const { page } = b;
  const picker = await newPageWithQuotes(page, 3);
  const values = await chosen(picker);
  const remove = (n) => picker.locator('.slug-multi-list li').nth(n).locator('.slug-multi-remove');

  await remove(1).focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await chosen(picker), [values[0], values[2]]);
  assert.deepEqual(await focused(page), { value: values[2], className: 'slug-multi-remove' }, 'the next row');

  await page.keyboard.press('Enter');
  assert.deepEqual(await focused(page), { value: values[0], className: 'slug-multi-remove' }, 'the one before');

  await page.keyboard.press('Enter');
  assert.equal(await chosen(picker).then((v) => v.length), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'slug-multi-add', 'the add-select');
  assert.deepEqual(b.errors(), []);
});

test("a quotes block's pull-quote switch keeps the focus when it changes", async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E pull focus ${Date.now()}`);
  await save(page);
  await submitAndWait(page, page.locator('button[name="block:add:quotes"]'));
  const picker = page.locator('#blocks .block-item').first().locator('slug-picker');
  const add = picker.locator('select.slug-multi-add');
  await add.selectOption({ index: 1 });
  await add.selectOption({ index: 1 });

  const pull = picker.locator('.slug-multi-list li').nth(1).locator('.slug-multi-pull-input');
  assert.match(await pull.getAttribute('aria-label'), /^Pull quote: \S/);
  await pull.focus();
  await page.keyboard.press('Space');
  assert.equal(await pull.isChecked(), true);
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('slug-multi-pull-input')),
    true,
    'the switch still has the focus',
  );
  const value = (await chosen(picker))[1];
  const flags = await page.evaluate(() => new FormData(document.getElementById('entry-form')).getAll('blocks[0].pull'));
  assert.deepEqual(flags, [value], 'the flag is in the form');
  assert.deepEqual(b.errors(), []);
});

/** The first page whose editor has a file block with two rows or more. */
async function pageWithFiles(page) {
  const ids = (await tree(page)).map((r) => r.id);
  for (const id of ids) {
    await page.goto(`${BASE}/collections/pages/${id}`);
    const blocks = page.locator('#blocks .block-item:has(file-rows)');
    const n = await blocks.count();
    for (let i = 0; i < n; i++) {
      if ((await blocks.nth(i).locator('file-rows li').count()) >= 2) return { id, index: await blocks.nth(i).getAttribute('data-index') };
    }
  }
  throw new Error('No page has a file block with two rows.');
}

/** A touch drag, finger down on one element and up on a point of another. */
async function touchDrag(page, from, to, y) {
  const client = await page.context().newCDPSession(page);
  const a = await from.boundingBox();
  const c = await to.boundingBox();
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: c.x + c.width / 2, y: c.y + c.height * y };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (let i = 1; i <= 10; i++) {
    const p = { x: start.x + ((end.x - start.x) * i) / 10, y: start.y + ((end.y - start.y) * i) / 10 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

test('file rows: reordered by the keyboard and by touch, renamed for their places, and saved', async () => {
  const { page } = b;
  const { id, index } = await pageWithFiles(page);
  const open = async () => {
    await page.goto(`${BASE}/collections/pages/${id}`);
    const block = page.locator(`#blocks .block-item[data-index="${index}"]`);
    if (!(await block.evaluate((el) => el.classList.contains('is-open')))) await block.locator('.block-expand').click();
    return block.locator('file-rows');
  };
  const paths = (rows) => rows.locator('.file-list-path').evaluateAll((els) => els.map((el) => el.value));

  let rows = await open();
  const first = await paths(rows);
  const grip = rows.locator('li').nth(0).locator('.file-list-grip');
  assert.equal(await grip.evaluate((el) => el.tagName), 'BUTTON');
  assert.equal(await rows.locator('li').nth(1).locator('.file-list-title').getAttribute('aria-label'), 'Title of file 2');
  assert.equal(await rows.locator('li').nth(1).locator('.file-list-remove').getAttribute('aria-label'), 'Remove file 2');

  // Keyboard: the first row down one place.
  await grip.focus();
  await page.keyboard.press('ArrowDown');
  const moved = [first[1], first[0], ...first.slice(2)];
  assert.deepEqual(await paths(rows), moved);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Move file 2', 'the focus moved with the row');
  assert.equal(
    await rows.locator('li').nth(1).locator('.file-list-path').getAttribute('name'),
    `blocks[${index}].rows[1].file`,
    'renumbered for its new place',
  );

  await save(page);
  rows = await open();
  assert.deepEqual(await paths(rows), moved, 'saved in that order');

  // Touch: the second row back to the top.
  await touchDrag(page, rows.locator('li').nth(1).locator('.file-list-grip'), rows.locator('li').nth(0), 0.2);
  assert.deepEqual(await paths(rows), first, 'a finger reorders too');

  await save(page);
  rows = await open();
  assert.deepEqual(await paths(rows), first, 'and that is saved');
  // The page's hero images are files this test's empty bucket never had.
  assert.deepEqual(b.errors().filter((e) => !/^404 .*\/thumb\//.test(e)), []);
});

test('a block drag: Escape puts the block back and ends it', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/pages/new`);
  await page.locator('#f-title').fill(`E2E escape ${Date.now()}`);
  await save(page);
  const types = await page.locator('.block-picker-grid button').evaluateAll((els) => els.slice(0, 2).map((el) => el.name));
  for (const name of types) await submitAndWait(page, page.locator(`button[name="${name}"]`));

  const items = page.locator('#blocks .block-item');
  const order = () => items.evaluateAll((els) => els.map((el) => el.dataset.blockType));
  const before = await order();
  assert.equal(before.length, 2);
  const url = page.url();

  // Closed, so both rows are on screen at once and the drag stays in view.
  for (let i = 0; i < 2; i++) {
    if (await items.nth(i).evaluate((el) => el.classList.contains('is-open'))) await items.nth(i).locator('.block-expand').click();
  }

  const grip = items.nth(1).locator('.block-grip');
  await grip.scrollIntoViewIfNeeded();
  const a = await grip.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  const c = await items.nth(0).boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + 4, { steps: 10 });
  assert.equal(await page.locator('#blocks .drop-before').count(), 1, 'the drop is marked');

  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#blocks .drop-before, #blocks .drop-after, #blocks .dragging').count(), 0, 'the marks are gone');

  let posted = false;
  page.on('request', (r) => { if (r.method() === 'POST') posted = true; });
  await page.mouse.up();
  await page.waitForTimeout(500);
  assert.equal(posted, false, 'letting go after Escape submits nothing');
  assert.equal(page.url(), url);
  assert.deepEqual(await order(), before, 'nothing moved');
  assert.deepEqual(b.errors(), []);
});
