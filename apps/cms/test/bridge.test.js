// The binding bridge, from both sides.
//
// This is the phase-2 gate kept as a test, because both halves of it fail
// quietly. A worker bundle that swallowed the Node branch fails at deploy, not
// here; and a `hold` call in the wrong module fails only in production, where
// every loader reads a second, empty copy of `bindings.js`.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import { EXPECTED } from '../../../packages/importer/verify.js';

// workerd is a child process. Without this the run passes and then hangs, which
// reads as a broken test rather than an open handle.
after(disposeLocalD1);

test('the worker bundle carries nothing only Node can run', () => {
  const bundle = readFileSync('dist/server/entry.js', 'utf8');

  // A literal `import('./db.node.js')` here is what wrangler follows into
  // miniflare, and the build fails on `node:fs`, `path` and `fs/promises` —
  // for a branch workerd can never take. `db.js` hides the specifier in a
  // variable so neither bundler can resolve it.
  assert.doesNotMatch(bundle, /from\s*['"]node:/, 'a node: import reached the bundle');
  assert.doesNotMatch(bundle, /from\s*['"]miniflare['"]/, 'miniflare reached the bundle');
  assert.match(bundle, /"@tmc\/content\/d1-node"/, 'the Node branch should survive as a bare specifier');
});

test('the same page renders off Node as it does off workerd', async () => {
  // The dashboard, which `/` redirects past. It is the page that reads the most
  // of the database in one loader, which is what makes it the bridge's witness.
  const res = await app.request('http://localhost/dashboard');
  assert.equal(res.status, 200);

  const html = await res.text();
  // Not the total: the write tests create and delete entries, and one of them
  // leaking once is enough to make an exact count fail for reasons that have
  // nothing to do with the bridge. Performances is the largest collection and
  // nothing writes to it.
  assert.match(html, new RegExp(`Performances</a>\\s*<span class="count">${EXPECTED.performances}<`), 'the loader read the local D1');
  assert.match(html, /\/collections\/social-links/, 'every collection is listed, empty or not');
});
