// The content tree as the model would write it: parse, map to rows, map back,
// emit. No database involved.
//
// This is the reference the byte round-trip compares against. Comparing the
// export against the *original* tree would fail on things the migration is
// allowed to change — YAML quoting, key order, an explicitly-null member — and
// hide the one thing worth knowing, which is whether the database lost anything.
// Splitting it in two makes each half answerable:
//
//   canonical vs export    did the database round-trip?      (verify, tier 1a)
//   original vs canonical  did the model drop a field?       (verify, tier 1b)

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emitFile } from '@tmc/content/emit';
import { fromRows } from '@tmc/content/rows';
import { COLLECTIONS } from '@tmc/content/schema';
import { buildModel } from './model.js';

/**
 * @param {string} root   the old repo's content/
 * @param {string} outDir where to write the canonical tree
 */
export function canonicalize(root, outDir) {
  const model = buildModel(root);

  for (const name of Object.keys(COLLECTIONS)) {
    mkdirSync(path.join(outDir, COLLECTIONS[name].dir), { recursive: true });
  }

  for (const record of model.records) {
    const file = fromRows(record.collection, record.rows, model.slugOf);
    writeFileSync(
      path.join(outDir, COLLECTIONS[record.collection].dir, record.filename),
      emitFile(file.attrs, file.body, file.format),
    );
  }

  return model;
}
