// What the old admin answered that this one has to answer the same way: its
// URLs, its upload contract and its delete — each a thing an editor or a
// bookmark relies on without ever seeing the code behind it.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';

after(disposeLocalD1);

const ORIGIN = 'http://localhost';
const request = (path, init = {}) => app.request(`${ORIGIN}${path}`, {
  ...init,
  headers: { origin: ORIGIN, ...(init.headers ?? {}) },
});

test('the old URLs still arrive', async () => {
  // Browsers ask for this whatever the page links, and the old worker answered.
  const icon = await request('/favicon.ico');
  assert.equal(icon.status, 301);
  assert.match(icon.headers.get('location'), /\/favicon\.svg$/);

  // The old page editor lived at /pages/{slug}: every bookmark has that shape.
  const page = await request('/pages/biography');
  assert.equal(page.status, 302);
  assert.match(page.headers.get('location'), /\/collections\/pages\/\d+$/);

  const gone = await request('/pages/no-such-page');
  assert.match(gone.headers.get('location'), /\/pages$/, 'an unknown slug lands on the tree');
});

test('a field upload refuses what the bucket will not take', async () => {
  const body = new FormData();
  body.append('file', new File(['MZ'], 'setup.exe'));
  body.append('folder', 'downloads');

  const res = await request('/api/upload', { method: 'POST', body });
  assert.equal(res.status, 415);
  assert.match((await res.json()).error, /\.exe/);
});

test('a file something still uses cannot be deleted from its tile', async () => {
  // The old endpoint deleted it anyway, and the site went on asking for it.
  const html = await (await request('/collections/recordings/1452')).text();
  const key = /name="media\.album_artwork" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(key, 'found a recording with artwork');

  const res = await request(`/api/media/${key}`, { method: 'DELETE' });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /Still used by 1 entry/);
});

test('every CMS response refuses to be framed', async () => {
  // Every action here is one click — Delete, Save & Publish, Trigger build — and
  // a page that framed the CMS invisibly could aim a visitor's click at any of them.
  for (const path of ['/pages', '/dashboard', '/media']) {
    const res = await request(path);
    assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/, path);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', path);
  }
});

test('an upload cannot name a folder with anything but letters, digits and dashes', async () => {
  const { safeFolder } = await import('../app/lib/media.js');
  assert.equal(safeFolder('hero-images'), 'hero-images', 'a real folder is untouched');
  assert.equal(safeFolder('/recording-images/'), 'recording-images');
  assert.equal(safeFolder('../Hero Images/"><script>'), 'heroimages/script');
  assert.equal(safeFolder('../..'), 'uploads', 'nothing left is the default folder');
  assert.equal(safeFolder(undefined), 'uploads');
});
