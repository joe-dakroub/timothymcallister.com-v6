// Drag-and-drop reordering, from the server's side of it. The element moves rows
// and posts the resulting tree; these are the posts it makes.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';

after(disposeLocalD1);

const ORIGIN = 'http://localhost';

const tree = async () => {
  const html = await (await app.request(`${ORIGIN}/pages`)).text();
  return [...html.matchAll(/data-id="(\d+)"\s+data-parent="(\d*)"\s+data-depth="(\d+)"/g)]
    .map(([, id, parent, depth]) => ({
      id: Number(id),
      parent: parent === '' ? null : Number(parent),
      depth: Number(depth),
    }));
};

const order = (rows) => app.request(`${ORIGIN}/pages`, {
  method: 'POST',
  headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    intent: 'order',
    order: JSON.stringify(rows.map((row, i) => ({
      id: row.id, parent_id: row.parent, sort_order: i,
    }))),
  }),
});

test('the tree carries what a drag needs to compute a drop', async () => {
  const rows = await tree();
  assert.equal(rows.length, 29);
  assert.ok(rows.some((r) => r.depth === 1 && r.parent !== null), 'children name their parent');
  assert.ok(rows.every((r) => (r.depth === 0) === (r.parent === null)), 'depth and parent agree');
});

test('re-parenting a page moves its children with it', async () => {
  const before = await tree();
  const child = before.find((r) => r.depth === 1);
  const otherRoot = before.find((r) => r.depth === 0 && r.id !== child.parent);

  const moved = before.map((r) => (r.id === child.id ? { ...r, parent: otherRoot.id } : r));
  assert.equal((await order(moved)).status, 200);

  const now = await tree();
  assert.equal(now.length, 29, 'nothing fell out of the tree');
  assert.equal(now.find((r) => r.id === child.id).parent, otherRoot.id);

  assert.equal((await order(before)).status, 200);
  assert.deepEqual(await tree(), before, 'and back again');
});

test('a page cannot be put inside itself', async () => {
  const before = await tree();
  const parent = before.find((r) => r.depth === 0 && before.some((c) => c.parent === r.id));
  const child = before.find((r) => r.parent === parent.id);

  // The foreign key is satisfied by a cycle — what a cycle actually does is make
  // both pages unreachable from any root, so the recursive CTE stops returning
  // them and they vanish with nothing logged.
  const res = await order(before.map((r) => (r.id === parent.id ? { ...r, parent: child.id } : r)));

  assert.equal(res.status, 200);
  assert.match(await res.text(), /inside itself/);
  assert.deepEqual(await tree(), before, 'and nothing moved');
});
