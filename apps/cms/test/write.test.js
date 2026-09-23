// The write path. Each test leaves the database as it found it, so the suite can
// run against the imported content without invalidating `npm run verify`.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import { db } from '../app/lib/db.js';

after(disposeLocalD1);

const ORIGIN = 'http://localhost';

const post = (path, fields) => app.request(`${ORIGIN}${path}`, {
  method: 'POST',
  // CSRF is on by default and checks this. Without it every one of these is a
  // 403, which is the framework working rather than the test being wrong.
  headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

const get = (path) => app.request(`${ORIGIN}${path}`);

/**
 * An entry's filename, which the editor does not show: it is derived from the
 * slug and the date, and there is nothing an editor can do with it. The database
 * is where the test asks now.
 *
 * @param {number|string} id
 */
async function filenameOf(id) {
  const row = await (await db()).prepare('SELECT filename FROM entries WHERE id = ?').bind(id).first();
  return row?.filename;
}

/** A slug, read off the field that sets it. */
const slugIn = (html) => html.match(/name="slug" value="([^"]*)"/)?.[1];

/** The id the list page links to first. */
async function firstId(collection) {
  const html = await (await get(`/collections/${collection}`)).text();
  return Number(html.match(new RegExp(`/collections/${collection}/(\\d+)`))[1]);
}

test('a post with no Origin is refused', async () => {
  const res = await app.request(`${ORIGIN}/collections/producers/new`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title: 'No origin' }),
  });

  assert.equal(res.status, 403);
});

test('creating, editing and deleting an entry', async () => {
  const created = await post('/collections/producers/new', { title: 'Test Label', published: 'on' });
  assert.equal(created.status, 303);

  const id = Number(created.headers.get('location').match(/producers\/(\d+)/)[1]);

  const edited = await post(`/collections/producers/${id}`, { title: 'Test Label Renamed', published: 'on' });
  assert.equal(edited.status, 303);

  const html = await (await get(`/collections/producers/${id}`)).text();
  assert.match(html, /name="title" value="Test Label Renamed"/);
  // The slug follows the title, and nothing else had to be rewritten for it to:
  // every reference in the database is an id.
  assert.equal(slugIn(html), 'test-label-renamed');

  const removed = await post(`/collections/producers/${id}`, { intent: 'delete' });
  assert.equal(removed.status, 303);
  assert.equal((await get(`/collections/producers/${id}`)).status, 404);
});

test('a title collision takes the next free slug rather than overwriting', async () => {
  const a = await post('/collections/producers/new', { title: 'Twice Over', published: 'on' });
  const b = await post('/collections/producers/new', { title: 'Twice Over', published: 'on' });

  const ids = [a, b].map((res) => Number(res.headers.get('location').match(/producers\/(\d+)/)[1]));
  const slugs = await Promise.all(ids.map(async (id) =>
    slugIn(await (await get(`/collections/producers/${id}`)).text())));

  assert.deepEqual(slugs, ['twice-over', 'twice-over-2']);

  for (const id of ids) await post(`/collections/producers/${id}`, { intent: 'delete' });
});

test('deleting something still referenced is refused, and says by what', async () => {
  const id = await firstId('producers');
  const res = await post(`/collections/producers/${id}`, { intent: 'delete' });

  // Not a redirect: nothing was written, so the loader re-renders with the
  // message rather than sending the editor somewhere else.
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Still referenced by/);
  assert.equal((await get(`/collections/producers/${id}`)).status, 200, 'and it is still there');
});

test('a save with no title is refused', async () => {
  const res = await post('/collections/producers/new', { title: '   ' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /A title is required/);
});

test('published is stored only when false', async () => {
  const created = await post('/collections/producers/new', { title: 'Quiet One' });
  const id = Number(created.headers.get('location').match(/producers\/(\d+)/)[1]);

  const html = await (await get(`/collections/producers/${id}`)).text();
  // The switch the stylesheet draws: a checkbox with no `checked`, its label and
  // a track. Unchecked is the absence of the attribute.
  assert.match(html, /<input type="checkbox" id="f-published" name="published">/, 'the box is unchecked');

  await post(`/collections/producers/${id}`, { intent: 'delete' });
});

test('a bodyless page stays YAML', async () => {
  // `formats[0]` is 'md' for pages, so a save with no body used to rename the
  // file — silently, and every page without prose has one.
  const pages = await (await get('/pages')).text();
  const id = pages.match(/\/pages\/(\d+)/)[1];

  const before = await filenameOf(id);

  const html = await (await get(`/collections/pages/${id}`)).text();
  const fields = [...html.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"[^>]*>/g)]
    .map(([, name, value]) => [name, value])
    .filter(([name]) => !name.startsWith('block'));
  const body = /<textarea[^>]*name="body"[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1] ?? '';

  await post(`/collections/pages/${id}`, [...fields, ['published', 'on'], ['body', body]]);

  const after = await filenameOf(id);
  assert.equal(after, before, 'the extension did not change');
});

test('a reference list keeps the order it was stored in', async () => {
  // The options in a `<select multiple>` were listed by title, and `slug-picker`
  // reads the selected ones in document order — so the chips showed a page's
  // hero quotes alphabetically, and `getAll` submitted them that way. A save
  // that changed nothing reordered the list on the site, and the only sign was
  // the quotes coming out in a different order than the editor was arranged in.
  const pages = await (await get('/pages')).text();
  const ids = [...pages.matchAll(/\/pages\/(\d+)/g)].map((m) => Number(m[1]));

  const withQuotes = [];
  for (const id of ids) {
    const rows = await (await db()).prepare(
      'SELECT quote_id FROM page_hero_quotes WHERE page_id = ? ORDER BY position',
    ).bind(id).all();
    if (rows.results.length > 1) { withQuotes.push([id, rows.results.map((r) => r.quote_id)]); break; }
  }
  assert.ok(withQuotes.length, 'a page with more than one hero quote to check');

  const [id, stored] = withQuotes[0];
  const html = await (await get(`/collections/pages/${id}`)).text();

  const select = html.slice(
    html.indexOf('name="hero_image.quotes"'),
    html.indexOf('</select>', html.indexOf('name="hero_image.quotes"')),
  );
  const rendered = [...select.matchAll(/<option value="(\d+)"([^>]*)>/g)]
    .filter(([, , attrs]) => attrs.includes('selected'))
    .map(([, value]) => Number(value));

  assert.deepEqual(rendered, stored, 'the chosen options render in stored order');
});

test('a block summarises its references in stored order', async () => {
  // The chips under a block came from the option list reordered to match the
  // block, and the summary beside the block label came from the same list
  // filtered by a set of ids — which gave them back by title. A collapsed block
  // listed its quotes alphabetically while the chips under it listed them the
  // way the site renders them.
  const database = await db();
  const row = await database.prepare(
    `SELECT b.id, b.page_id FROM blocks b
     JOIN block_refs r ON r.block_id = b.id
     WHERE b.type = 'quotes' GROUP BY b.id HAVING count(*) > 1 LIMIT 1`,
  ).first();
  assert.ok(row, 'a quotes block with more than one reference to check');

  const refs = await database.prepare(
    `SELECT e.title FROM block_refs r JOIN entries e ON e.id = r.entry_id
     WHERE r.block_id = ? ORDER BY r.position`,
  ).bind(row.id).all();
  const stored = refs.results.map((r) => r.title);

  const html = await (await get(`/collections/pages/${row.page_id}`)).text();
  const summaries = [...html.matchAll(/<span class="block-summary">([^<]*)<\/span>/g)]
    .map((m) => m[1].trim());

  assert.ok(
    summaries.includes(stored.slice(0, 3).join(', ') + (stored.length > 3 ? ` +${stored.length - 3}` : '')),
    `a summary reads in stored order (${stored.join(', ')}), got ${JSON.stringify(summaries)}`,
  );
});
