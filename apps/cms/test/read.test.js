// The read path, against the real imported database. Nothing is stubbed: these
// go through the same app a browser talks to.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import { EXPECTED } from '../../../packages/importer/verify.js';

after(disposeLocalD1);

const get = async (path) => {
  const res = await app.request(`http://localhost${path}`);
  return { res, html: await res.text() };
};

test('a collection lists its entries', async () => {
  const { res, html } = await get('/collections/news');
  assert.equal(res.status, 200);
  assert.equal(html.match(/\/collections\/news\/\d+/g).length, 25, 'all 25 news items');
});

test('an unknown collection is a 404, not a crash', async () => {
  const { res, html } = await get('/collections/nope');
  assert.equal(res.status, 404);
  assert.match(html, /No collection called/);
});

test('paging a large collection reports the whole total', async () => {
  const { html } = await get('/collections/performances?page=2');
  assert.match(html, new RegExp(`of ${EXPECTED.performances}\\b`));
  assert.match(html, /class="page-btn active"[^>]*>2</, 'page 2 is the current one');
});

test('a list with no search term binds the right number of parameters', async () => {
  // The count query names one placeholder and the row query three. Sharing a
  // numbered parameter list between them worked only when a search term happened
  // to make the arithmetic come out right, so an unsearched list 500ed.
  const { res } = await get('/collections/quotes');
  assert.equal(res.status, 200);
});

test('search finds a venue, which lives in search_doc rather than in the title', async () => {
  const { html } = await get('/search?q=carnegie&fragment=results');
  assert.match(html, /Carnegie Hall Debut/);
  assert.doesNotMatch(html, /<html/, 'a fragment is the element alone');
});

test('the page tree returns every page, nested', async () => {
  const { html } = await get('/pages');
  // Anchored on the attribute: a bare /page-tree-row/ also matches the selector
  // in this page's own <style>, which transclude inlines into the head.
  assert.equal(html.match(/class="page-tree-row"/g).length, 29);
  assert.match(html, /--depth: 1/, 'children are indented by their depth');
  // Home and Biography both carry `order: 0`, and the tie used to fall to the
  // title — which put the site's front page second.
  assert.ok(html.indexOf('>Home<') < html.indexOf('>Biography<'), 'Home leads the tree');
});

test('an entry resolves its references to titles and lists what points at it', async () => {
  const { html: pages } = await get('/pages');
  const id = pages.match(/\/pages\/(\d+)/)[1];

  const { res, html } = await get(`/collections/pages/${id}`);
  assert.equal(res.status, 200);
  // The stylesheet's field pattern is <div class="field"><label>…</label><control>,
  // not a label wrapping the control — matching it is what made the forms look
  // like the rest of the CMS.
  assert.match(html, /<label for="f-menu_title">Menu title \(optional\)<\/label>/, 'detail-table fields are editable');
  // The old page editor never asked for a template, and a typo in one changes
  // how the page renders. It is carried, not shown.
  assert.doesNotMatch(html, /<label for="f-template">/, 'the template is not a field');
  assert.match(html, /<input type="hidden" name="template"/, 'but it is round-tripped');
  // "Hero quotes", not "Hero image quotes": the label comes from the registry,
  // which carries the names the old CMS used where deriving one reads badly.
  assert.match(html, /<label for="f-hero_image.quotes">Hero quotes<\/label>/, 'and reference lists too');
});

test('a quote option names the quote, not only who said it', async () => {
  // Ten quote titles are held by two entries each — two `The Washington Post`,
  // two `William Bolcom` — so a picker listing titles alone offers the same
  // name twice and names no quote at all.
  const { html: pages } = await get('/pages');
  const id = pages.match(/\/pages\/(\d+)/)[1];
  const { html } = await get(`/collections/pages/${id}`);

  const options = [...html.matchAll(
    /<option[^>]*data-title="([^"]*)"\s*data-hint="([^"]*)"[^>]*>([^<]*)</g,
  )];
  assert.ok(options.length > 0, 'the hero quotes picker carries the parts');

  const [, title, hint, label] = options[0];
  assert.ok(hint.length > 0, 'a quote option has a hint');
  // Compared by length, not by text: an attribute value and a text node are
  // escaped differently — `McAllister's` is `&#39;` in the one and itself in
  // the other — so the same hint does not match itself across the two.
  assert.ok(label.startsWith(`${title} — `), 'the label leads with the title');
  assert.ok(label.length > title.length + 3, 'and carries the quote after it');
});

test('the nav keeps its section selected on a record, Pages included', async () => {
  // A page's record is under /collections/pages, and the Pages link is /pages.
  const current = (html) => /<a[^>]*href="([^"]+)"[^>]*class="current"/.exec(html)?.[1];

  const pages = await get('/pages');
  const id = pages.html.match(/\/pages\/(\d+)/)[1];
  assert.equal(current((await get(`/collections/pages/${id}`)).html), '/pages', 'a page record');
  assert.equal(current((await get('/collections/pages/new')).html), '/pages', 'a new page');
  assert.equal(current(pages.html), '/pages', 'the tree');

  const list = await get('/collections/quotes');
  const quote = list.html.match(/\/collections\/quotes\/(\d+)/)[1];
  assert.equal(current((await get(`/collections/quotes/${quote}`)).html), '/collections/quotes', 'any other record');
});

test('an id from another collection is not found under this one', async () => {
  const { res } = await get('/collections/quotes/1');   // id 1 is a composer
  assert.equal(res.status, 404);
});

test('the editor sidebar is inside the form it belongs to', async () => {
  // A stray `</div>` once closed `<form class="editor">` early, and the browser
  // put `.col-side` after it. Nothing failed: the page rendered, the tests
  // passed — they post their fields directly — and every rule scoped
  // `form.editor .col-side …` silently stopped matching. What it cost was the
  // two controls that live there. A save from a browser sent no `published`,
  // which `readForm` reads as false, and no `slug`, which re-derives it from the
  // title.
  const list = await get('/collections/news');
  const id = list.html.match(/\/collections\/news\/(\d+)/)[1];
  const { html } = await get(`/collections/news/${id}`);

  // From the editor's own opening tag to the next `</form>`. Not the first one
  // in the document — that belongs to the sidebar's search box.
  const from = html.indexOf('<form class="editor"');
  const form = html.slice(from, html.indexOf('</form>', from));
  assert.match(form, /class="col-side"/, 'the sidebar is in the form');
  assert.match(form, /name="published"/, 'and so is the published toggle');
  assert.match(form, /name="slug"/, 'and the slug');
});

test('Pages is the tree, from every link and from the old URL', async () => {
  // The registry gives pages no list columns, so `/collections/pages` renders a
  // table with none — and the dashboard linked there while the sidebar linked to
  // the tree. One helper answers it now, and the old URL still arrives.
  // `/` is the tree now, and the dashboard is a link in the sidebar's footer.
  const home = await get('/');
  assert.equal(home.res.status, 302);
  assert.match(home.res.headers.get('location'), /\/pages$/);

  const { html } = await get('/dashboard');
  const dashboard = html.slice(html.indexOf('<ul class="collections">'));
  assert.match(dashboard, /href="\/pages"[^>]*>Pages</, 'the dashboard points at the tree');

  const { res } = await get('/collections/pages');
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /\/pages$/);

  // The editor underneath it is a different route and keeps working.
  const tree = await get('/pages');
  const id = tree.html.match(/\/pages\/(\d+)/)[1];
  assert.equal((await get(`/collections/pages/${id}`)).res.status, 200);
  assert.equal((await get('/collections/pages/new')).res.status, 200);
});
