// docs/schema.md is generated from the registry. A field added to `schema.js`
// without `npm run docs:schema` leaves the document describing a model that is
// no longer the one in the code.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('docs/schema.md is what the registry generates', () => {
  const root = new URL('../../../', import.meta.url);
  const generated = execFileSync('node', ['scripts/schema-doc.js'], { cwd: root, encoding: 'utf8' });
  const committed = readFileSync(new URL('docs/schema.md', root), 'utf8');
  assert.equal(committed, generated, 'run `npm run docs:schema`');
});
