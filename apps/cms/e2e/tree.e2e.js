// The page tree at /pages: reorder by dragging a row's handle, nest a page by
// dropping it onto another, and the moves that must be refused. Pointer events,
// as a finger or a mouse makes them — the tree does not use HTML5 drag and drop,
// which a touch screen never fires.
//
// Every move is checked after a reload, so what is asserted is what was saved.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BASE, drag, openBrowser, startCms } from './harness.js';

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

/** The tree as saved: each row's id, parent and depth, in order. */
async function tree(page) {
  await page.goto(`${BASE}/pages`);
  return page.$$eval('.page-tree-row', (rows) =>
    rows.map((r) => ({ id: r.dataset.id, parent: r.dataset.parent ?? '', depth: Number(r.dataset.depth), home: 'home' in r.dataset && r.dataset.home !== 'false' })),
  );
}

const row = (page, id) => page.locator(`.page-tree-row[data-id="${id}"]`);

/** Drops the row `id` on `target`, `where` being before, into or after. */
async function move(page, id, target, where) {
  const y = { before: 0.1, into: 0.5, after: 0.9 }[where];
  const saved = page.waitForResponse((r) => r.url().includes('/pages?fragment=tree') && r.request().method() === 'POST');
  await drag(page, row(page, id).locator('.drag-handle'), row(page, target), { x: 0.5, y });
  const response = await saved;
  assert.equal(response.status(), 200, 'the move was saved');
}

/** The top-level pages after Home, in order. */
const topLevel = (rows) => rows.filter((r) => !r.home && !rows.some((p) => p.id === r.parent && !p.home));

test('Home leads, and has no handle to drag', async () => {
  const { page } = b;
  const rows = await tree(page);
  assert.equal(rows[0].home, true, 'Home is the first row');
  assert.equal(await row(page, rows[0].id).locator('.drag-handle:not(.drag-handle-placeholder)').count(), 0);
  assert.deepEqual(b.errors(), []);
});

test('a page dragged above its sibling stays there', async () => {
  const { page } = b;
  const top = topLevel(await tree(page));
  const [first, second] = [top[0], top[1]];

  await move(page, second.id, first.id, 'before');
  const after = topLevel(await tree(page));
  assert.deepEqual([after[0].id, after[1].id], [second.id, first.id]);

  // And back.
  await move(page, first.id, second.id, 'before');
  assert.deepEqual(topLevel(await tree(page)).slice(0, 2).map((r) => r.id), [first.id, second.id]);
  assert.deepEqual(b.errors(), []);
});

test('a page dropped onto another goes inside it, and comes back out', async () => {
  const { page } = b;
  const top = topLevel(await tree(page));
  // Two top-level pages with no children of their own.
  const rows = await tree(page);
  const leaves = top.filter((t) => !rows.some((r) => r.parent === t.id));
  const [mover, target] = leaves;

  await move(page, mover.id, target.id, 'into');
  let now = await tree(page);
  const moved = now.find((r) => r.id === mover.id);
  assert.equal(moved.parent, target.id, 'nested under the target');
  assert.equal(moved.depth, now.find((r) => r.id === target.id).depth + 1);

  // Out again, after the target.
  await move(page, mover.id, target.id, 'after');
  now = await tree(page);
  assert.equal(now.find((r) => r.id === mover.id).parent, now.find((r) => r.id === target.id).parent, 'a sibling again');
  assert.deepEqual(b.errors(), []);
});

test('nothing goes above Home: a drop on it lands first after it', async () => {
  const { page } = b;
  const rows = await tree(page);
  const top = topLevel(rows);
  const last = top.at(-1);

  await move(page, last.id, rows[0].id, 'before');
  const now = await tree(page);
  assert.equal(now[0].home, true, 'Home still leads');
  assert.equal(topLevel(now)[0].id, last.id, 'the page is first after it');
  assert.deepEqual(b.errors(), []);
});

test('a page cannot be dropped inside its own child', async () => {
  const { page } = b;
  const rows = await tree(page);
  const parent = rows.find((r) => !r.home && rows.some((c) => c.parent === r.id));
  const child = rows.find((r) => r.parent === parent.id);
  const before = rows;

  await drag(page, row(page, parent.id).locator('.drag-handle'), row(page, child.id), { y: 0.5 });
  await page.waitForTimeout(500);
  assert.deepEqual(await tree(page), before, 'nothing moved');
  // A refusal may be a 4xx the tree reports; an exception is not.
  assert.deepEqual(b.errors().filter((e) => !/^4\d\d /.test(e)), []);
});

test('a section collapses and opens again', async () => {
  const { page } = b;
  const rows = await tree(page);
  const parent = rows.find((r) => !r.home && rows.some((c) => c.parent === r.id));
  const child = rows.find((r) => r.parent === parent.id);

  await row(page, parent.id).locator('.page-tree-toggle').click();
  assert.equal(await row(page, child.id).isVisible(), false);
  await row(page, parent.id).locator('.page-tree-toggle').click();
  assert.equal(await row(page, child.id).isVisible(), true);
  assert.deepEqual(b.errors(), []);
});
