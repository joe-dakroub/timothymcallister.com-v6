// The block editor. Ten heterogeneous types, edited as fields in the page's own
// form, with add, remove and move as submit buttons.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import { db } from '../app/lib/db.js';

after(disposeLocalD1);

const ORIGIN = 'http://localhost';
const get = (path) => app.request(`${ORIGIN}${path}`);

const post = (path, fields) => app.request(`${ORIGIN}${path}`, {
  method: 'POST',
  headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

/** The page with the most blocks on it, which is the one worth exercising. */
async function busiestPage() {
  const html = await (await get('/pages')).text();
  const ids = [...html.matchAll(/\/pages\/(\d+)/g)].map((m) => Number(m[1]));

  let best = { id: ids[0], blocks: -1, html: '' };
  for (const id of ids) {
    const page = await (await get(`/collections/pages/${id}`)).text();
    const blocks = (page.match(/name="blocks\[\d+\]\.type"/g) ?? []).length;
    if (blocks > best.blocks) best = { id, blocks, html: page };
  }
  return best;
}

/**
 * Every field the editor form would submit, so a save is a real round trip.
 *
 * Scoped to that one form, because a browser is. Gathering inputs from the whole
 * page picked up the delete form as well, and "save this page unchanged" deleted
 * it — which is a fair description of what an over-broad selector does.
 */
function formFrom(page) {
  const start = page.indexOf('<form class="editor"');
  const html = page.slice(start, page.indexOf('</form>', start));
  const fields = [];

  for (const [, name, value] of html.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"[^>]*>/g)) {
    fields.push([name, value]);
  }
  for (const [, name] of html.matchAll(/<input type="checkbox" name="([^"]+)" checked[^>]*>/g)) {
    fields.push([name, 'on']);
  }
  for (const [, name, body] of html.matchAll(/<textarea[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g)) {
    fields.push([name, body]);
  }
  for (const [, name, options] of html.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    for (const [, value] of options.matchAll(/<option[^>]*value="(\d+)"[^>]*\sselected/g)) {
      fields.push([name, value]);
    }
  }

  return fields;
}

const typesOn = (id) => get(`/collections/pages/${id}`)
  .then((r) => r.text())
  .then((h) => [...h.matchAll(/name="blocks\[\d+\]\.type" value="([^"]*)"/g)].map((m) => m[1]));

test('saving a page unchanged leaves its blocks exactly as they were', async () => {
  const page = await busiestPage();
  assert.ok(page.blocks > 0, 'found a page with blocks');

  const before = await typesOn(page.id);

  const res = await post(`/collections/pages/${page.id}`, formFrom(page.html));
  assert.equal(res.status, 303);

  assert.deepEqual(await typesOn(page.id), before);
});

test('adding, moving and removing a block', async () => {
  const page = await busiestPage();
  const before = await typesOn(page.id);

  await post(`/collections/pages/${page.id}`, [...formFrom(page.html), ['block:add:video', '']]);
  const added = await typesOn(page.id);
  assert.deepEqual(added, [...before, 'video'], 'the new block lands at the end');

  const withNew = await (await get(`/collections/pages/${page.id}`)).text();
  const last = added.length - 1;
  // A drag says where it let go.
  await post(`/collections/pages/${page.id}`, [...formFrom(withNew), [`block:move:${last}:${last - 1}`, '']]);

  const moved = await typesOn(page.id);
  assert.equal(moved[last - 1], 'video', 'and moves up one place');

  const withMoved = await (await get(`/collections/pages/${page.id}`)).text();
  await post(`/collections/pages/${page.id}`, [...formFrom(withMoved), [`block:remove:${last - 1}`, '']]);

  assert.deepEqual(await typesOn(page.id), before, 'and is gone again');
});

test('the old block menu: duplicate, move to bottom, move to top', async () => {
  const page = await busiestPage();
  const before = await typesOn(page.id);
  const first = before[0];
  const again = async () => (await get(`/collections/pages/${page.id}`)).text();

  await post(`/collections/pages/${page.id}`, [...formFrom(page.html), ['block:duplicate:0', '']]);
  assert.deepEqual(await typesOn(page.id), [first, ...before], 'a copy lands directly below the original');

  await post(`/collections/pages/${page.id}`, [...formFrom(await again()), ['block:bottom:1', '']]);
  assert.deepEqual(await typesOn(page.id), [...before, first], 'Move to bottom');

  const res = await post(`/collections/pages/${page.id}`, [...formFrom(await again()), [`block:top:${before.length}`, '']]);
  assert.deepEqual(await typesOn(page.id), [first, ...before], 'Move to top');
  // Every operation reloads the editor, so the block it touched comes back open.
  assert.match(res.headers.get('location'), /\?block=0$/, 'and the moved block is the one shown');

  await post(`/collections/pages/${page.id}`, [...formFrom(await again()), ['block:remove:0', '']]);
  assert.deepEqual(await typesOn(page.id), before, 'and the copy is gone again');
});

test('a block operation does not flash "Saved" — it is a step, not an end', async () => {
  const page = await busiestPage();
  const res = await post(`/collections/pages/${page.id}`, [...formFrom(page.html), ['block:add:video', '']]);

  assert.equal(res.status, 303);
  assert.doesNotMatch(res.headers.get('location'), /\?saved/);

  const withNew = await (await get(`/collections/pages/${page.id}`)).text();
  const last = withNew.match(/name="blocks\[\d+\]\.type"/g).length - 1;
  await post(`/collections/pages/${page.id}`, [...formFrom(withNew), [`block:remove:${last}`, '']]);
});

/** The first page carrying whatever `find` matches, and that page's HTML. */
async function pageWith(find) {
  const list = await (await get('/pages')).text();
  for (const id of [...new Set([...list.matchAll(/\/pages\/(\d+)/g)].map((m) => Number(m[1])))]) {
    const html = await (await get(`/collections/pages/${id}`)).text();
    if (find.test(html)) return { id, html };
  }
  throw new Error(`no page matched ${find}`);
}

const rowsOn = (html) =>
  [...html.matchAll(/name="blocks\[(\d+)\]\.rows\[\d+\]\.file" value="([^"]*)"/g)]
    .map(([, block, file]) => ({ block: Number(block), file }));

test('a file row is removed by its own ✕, and the others keep their order', async () => {
  const { id, html } = await pageWith(/\.rows\[0\]\.file/);
  const before = rowsOn(html).filter((r) => r.file);
  assert.ok(before.length > 1, 'found a block with more than one file');

  await post(`/collections/pages/${id}`, [...formFrom(html), [`block:row:${before[0].block}:0`, '']]);

  const after = rowsOn(await (await get(`/collections/pages/${id}`)).text()).filter((r) => r.file);
  assert.deepEqual(after.map((r) => r.file), before.slice(1).map((r) => r.file));
});

test('a pull-quote flag survives a save that has nothing to do with it', async () => {
  // Sorted, because these are a set: the editor lists them in the order the
  // quotes are in, and a save can legitimately renumber that.
  const pulls = (html) =>
    [...html.matchAll(/name="blocks\[\d+\]\.pull"[^>]*value="(\d+)"/g)].map((m) => m[1]).sort();

  // Anchored on the input, because `pullname="blocks[4].pull"` on the picker
  // ends in the same characters and matches a block with nothing pulled.
  const { id, html } = await pageWith(/<input[^>]*name="blocks\[\d+\]\.pull"/);
  const before = pulls(html);
  assert.ok(before.length, 'found a block with a pulled quote');

  const res = await post(`/collections/pages/${id}`, formFrom(html));
  assert.equal(res.status, 303);

  assert.deepEqual(pulls(await (await get(`/collections/pages/${id}`)).text()), before);
});

test('the preview renders through the same markdown the site uses', async () => {
  const res = await app.request(`${ORIGIN}/preview?fragment=out`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ body: 'A **bold** claim\nand a new line.' }),
  });

  const html = await res.text();
  assert.match(html, /<strong>bold<\/strong>/);
  // `breaks: true`, as the old build set it: the content was written expecting a
  // single newline to be a line break.
  assert.match(html, /<br\s*\/?>/);
});

test('a body saved through the editor keeps its line endings', async () => {
  // A `<textarea>` submits CRLF — the HTML spec's own normalisation — while the
  // database and every content file use LF. Without normalising on the way in,
  // one save rewrote every line of a body with a carriage return on the end:
  // invisible in the editor, invisible on the site, and a changed line in all
  // 731 bodies the next time anything diffed them.
  const { id } = await pageWith(/<textarea[^>]*name="body"[^>]*>[^<]*\n/);
  const before = await (await get(`/collections/pages/${id}`)).text();
  const body = /<textarea[^>]*name="body"[^>]*>([\s\S]*?)<\/textarea>/.exec(before)[1];

  const res = await app.request(`${ORIGIN}/collections/pages/${id}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    // What a browser sends for that same textarea.
    body: new URLSearchParams([...formFrom(before).filter(([n]) => n !== 'body'),
      ['body', body.replace(/\n/g, '\r\n')]]),
  });
  assert.equal(res.status, 303);

  const stored = await (await db()).prepare('SELECT body FROM entries WHERE id = ?').bind(id).first();
  assert.equal(stored.body.includes('\r'), false, 'no carriage returns reached the database');
});

test('every label names a control that can take one, and no id is used twice', async () => {
  // The editor used to wrap each field in a `<fieldset>` and name it with a
  // `<label>` bound to nothing — inside a block, the controls had no
  // accessible name at all. A media field's own value is
  // `<input type="hidden">`, which is not a labelable element, so a `for`
  // pointing at one named nothing either.
  const { html } = await busiestPage();

  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, new Set(ids).size, 'ids are unique');

  const named = new Set(ids);
  const unlabelable = new Set(
    [...html.matchAll(/<input\b[^>]*>/g)]
      .filter((m) => m[0].includes('type="hidden"'))
      .map((m) => /\bid="([^"]+)"/.exec(m[0])?.[1])
      .filter(Boolean),
  );

  const labels = [...html.matchAll(/<label\b[^>]*?\bfor="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(labels.length > 0, 'the form has bound labels');
  for (const target of labels) {
    assert.ok(named.has(target), `a label names ${target}, which is on the page`);
    assert.ok(!unlabelable.has(target), `${target} is a control that can take a label`);
  }

  // The one group left is the block region, and a group's name is its legend.
  assert.match(html, /<legend>Page blocks<\/legend>/);
  assert.equal(html.match(/<fieldset/g).length, 1, 'nothing else is a fieldset');
});
