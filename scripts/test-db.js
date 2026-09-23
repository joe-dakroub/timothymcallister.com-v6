#!/usr/bin/env node
// A throwaway copy of the local database for the tests to write to.
//
// The suite creates entries, deletes them and renumbers a page's siblings. Doing
// that to the development database left it differing from the tree the migration
// was verified against — `npm run verify` reported eleven changed files, all of
// them the reorder test doing exactly what it is supposed to do.
//
// The copy keeps the same database id, so the sqlite file inside keeps the same
// name and nothing has to know it moved.

import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FROM = path.join(REPO, '.wrangler/state');
const TO = path.join(REPO, '.tmc-test-state');

if (!existsSync(FROM)) {
  console.error('No local database yet. Run `npm run db:migrate && npm run import` first.');
  process.exit(1);
}

rmSync(TO, { recursive: true, force: true });
cpSync(FROM, TO, { recursive: true });

console.log(`[test-db] ${path.relative(REPO, FROM)} -> ${path.relative(REPO, TO)}`);
