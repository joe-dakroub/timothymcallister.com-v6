// Create, read, update and delete, in every collection, through the editor.
//
// Each collection's form is filled from what it renders rather than from a list
// kept here: every named, visible control gets a value its type accepts, the
// entry is saved, and a fresh load must show every one of them back. A field the
// form draws and the save drops fails here by name.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { COLLECTION_NAMES } from '@tmc/content/schema';
import { BASE, acceptNextDialog, openBrowser, save, startCms } from './harness.js';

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

/** Every control a person can type into or choose in, with its name. */
const controls = (page) =>
  page.$$eval('#entry-form [name]:is(input, textarea, select)', (els) =>
    els
      .filter((el) => el.offsetParent !== null && !el.closest('dialog'))
      .filter((el) => !['hidden', 'file', 'submit', 'button'].includes(el.type))
      .filter((el) => el.name !== 'slug')
      .map((el) => ({
        name: el.name,
        type: el.type,
        pattern: el.getAttribute('pattern') ?? '',
        options: el.tagName === 'SELECT' ? el.options.length : 0,
      })),
  );

/** A value the control's type accepts, different for every field. */
function valueFor({ name, type, pattern }, stamp) {
  switch (type) {
    case 'url': return `https://example.com/${encodeURIComponent(name)}`;
    case 'email': return 'e2e@example.com';
    case 'date': return '2024-05-06';
    case 'time': return '19:30';
    case 'color': return '#123456';
    case 'number': return '7';
    case 'text': return pattern ? '7' : `E2E ${name} ${stamp}`;
    case 'textarea': return `An **e2e** body for ${name}.\n\nA second paragraph.`;
    default: return `E2E ${name} ${stamp}`;
  }
}

/** What the form holds now, for the named controls only. */
const read = (page, names) =>
  page.evaluate((names) => {
    const out = {};
    for (const name of names) {
      const el = document.querySelector(`#entry-form [name="${CSS.escape(name)}"]`);
      out[name] = el.type === 'checkbox' ? el.checked : el.value;
    }
    return out;
  }, names);

for (const collection of COLLECTION_NAMES) {
  test(`${collection}: create, read back, rename, delete`, async () => {
    const { page } = b;
    const stamp = `${Date.now()}`;

    await page.goto(`${BASE}/collections/${collection}/new`);
    const fields = await controls(page);
    assert.ok(fields.some((f) => f.name === 'title'), 'the form has a title');

    for (const field of fields) {
      const control = page.locator(`#entry-form [name="${field.name}"]`).first();
      if (field.type === 'checkbox') {
        // Published stays on, so the entry is one the lists show; every other
        // toggle flips, so a save that ignores it is caught.
        // The toggle's track and label sit over the box, as they do for a
        // person, who clicks the label.
        if (field.name !== 'published') await control.setChecked(!(await control.isChecked()), { force: true });
      } else if (field.type.startsWith('select')) {
        if (field.options > 1) await control.selectOption({ index: 1 });
      } else {
        await control.fill(valueFor(field, stamp));
      }
    }
    const title = `E2E ${collection} ${stamp}`;
    await page.locator('#f-title').fill(title);
    const expected = await read(page, fields.map((f) => f.name));

    await save(page);
    assert.match(page.url(), /\?saved$/, 'a save lands on the entry with the flash');
    assert.equal(await page.locator('.flash.ok').textContent(), 'Saved.');
    const id = page.url().match(/\/(\d+)\?saved$/)[1];

    // A fresh load, not the page the save redirected to.
    await page.goto(`${BASE}/collections/${collection}/${id}`);
    assert.deepEqual(await read(page, Object.keys(expected)), expected, 'every field comes back as it was saved');
    assert.ok((await page.locator('#f-slug').inputValue()).length > 0, 'a slug was derived');

    // The list shows it, and its search finds it. Pages have no list: they are
    // the tree at /pages, where a row links by the page's old URL.
    const listed = async () => {
      if (collection === 'pages') {
        await page.goto(`${BASE}/pages`);
        return page.locator(`a.page-tree-title[href="/pages/${id}"]`);
      }
      await page.goto(`${BASE}/collections/${collection}?q=${encodeURIComponent(stamp)}`);
      return page.locator(`a[href="/collections/${collection}/${id}"]`).first();
    };
    assert.equal(await (await listed()).count(), 1, 'the list finds it');

    // Rename.
    await page.goto(`${BASE}/collections/${collection}/${id}`);
    await page.locator('#f-title').fill(`${title} renamed`);
    await save(page);
    assert.match(await (await listed()).textContent(), /renamed/);

    // Delete, through the confirm.
    await page.goto(`${BASE}/collections/${collection}/${id}`);
    const asked = acceptNextDialog(page);
    await Promise.all([page.waitForURL(/\/(collections\/[^/]+|pages)$/), page.locator('button[form="delete-form"]').click()]);
    assert.equal(await asked, 'Delete this entry? This cannot be undone.');
    assert.equal((await page.request.get(`${BASE}/collections/${collection}/${id}`)).status(), 404, 'it is gone');

    assert.deepEqual(b.errors(), []);
  });
}

test('a whole-number field refuses anything else before it is sent', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/social-links/new`);
  await page.locator('#f-title').fill('E2E order check');
  await page.locator('#f-url').fill('https://example.com/');
  await page.locator('#f-order').fill('first');
  await page.locator('button[form="entry-form"]').click();
  assert.match(page.url(), /\/new$/, 'not sent');
  assert.equal(await page.locator('#f-order').evaluate((el) => el.validity.patternMismatch), true);
  await page.locator('#f-order').fill('3');
  await save(page);
  assert.equal(await page.locator('#f-order').inputValue(), '3');
});

test('a new entry with no title is not sent', async () => {
  const { page } = b;
  await page.goto(`${BASE}/collections/news/new`);
  await page.locator('button[form="entry-form"]').click();
  // The browser's own check stops it: still on /new, and the title is invalid.
  assert.match(page.url(), /\/new$/);
  assert.equal(await page.locator('#f-title').evaluate((el) => el.validity.valueMissing), true);
});

test('deleting an entry something points at is refused, and says what', async () => {
  const { page } = b;
  // A producer referenced by a recording.
  await page.goto(`${BASE}/collections/producers`);
  const hrefs = await page.$$eval('table.entries a[href^="/collections/producers/"]', (as) => as.map((a) => a.getAttribute('href')));
  let refused = false;
  for (const href of hrefs) {
    await page.goto(BASE + href);
    if (!(await page.locator('.ref-list li').count())) continue;
    const asked = acceptNextDialog(page);
    await Promise.all([page.waitForLoadState('domcontentloaded'), page.locator('button[form="delete-form"]').click()]);
    await asked;
    await page.waitForLoadState('domcontentloaded');
    assert.equal(await page.locator('.flash.err').count(), 1, 'the refusal is shown');
    assert.match(await page.locator('.flash.err').textContent(), /\S/);
    assert.equal((await page.request.get(BASE + href)).status(), 200, 'and the producer is still there');
    refused = true;
    break;
  }
  assert.ok(refused, 'found a referenced producer to try');
  assert.deepEqual(b.errors(), []);
});
