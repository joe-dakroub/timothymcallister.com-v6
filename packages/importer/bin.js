#!/usr/bin/env node
// The migration, as commands.
//
//   canonicalize   write the content tree as the model would write it
//   import         load the tree into D1  (--remote for the deployed database)
//   export         write D1 back out to files
//   verify         canonicalize, export, and check all three tiers
//   inventory      every field that occurs in the tree, with counts

import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localD1 } from '@tmc/content/d1-local';
import { canonicalize } from './canonicalize.js';
import { importTree } from './import.js';
import { exportTree } from './export.js';
import { diffSemantics, diffTrees, invariants } from './verify.js';
import { EXPECTED_TEXT_DIFFERENCES, compareOrder, compareSites, compareText } from './html.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE = process.env.TMC_CONTENT
  ?? path.resolve(REPO, '../timothymcallister.com/content');
const WORK = path.join(REPO, '.tmc-verify');
const DATABASE_ID = '07d459dc-b2ca-44f0-8f7f-17bb8844d8ba';

const db = () => localD1({
  stateDir: path.join(REPO, '.wrangler/state'),
  migrationsDir: path.join(REPO, 'migrations'),
  databaseId: DATABASE_ID,
});

const [command, ...args] = process.argv.slice(2);

const commands = {
  async canonicalize() {
    const out = args[0] ?? path.join(WORK, 'canonical');
    rmSync(out, { recursive: true, force: true });
    const model = canonicalize(SOURCE, out);
    console.log(`${model.records.length} files written to ${rel(out)}`);
  },

  async import() {
    console.log(`importing ${rel(SOURCE)}`);
    const model = await importTree(await db(), SOURCE);
    console.log(`${model.records.length} entries imported`);
  },

  async export() {
    const out = args[0] ?? path.join(WORK, 'exported');
    rmSync(out, { recursive: true, force: true });
    const n = await exportTree(await db(), out);
    console.log(`${n} files written to ${rel(out)}`);
  },

  async verify() {
    const canonicalDir = path.join(WORK, 'canonical');
    const exportedDir = path.join(WORK, 'exported');
    rmSync(WORK, { recursive: true, force: true });

    canonicalize(SOURCE, canonicalDir);
    await exportTree(await db(), exportedDir);

    const tier1a = diffTrees(canonicalDir, exportedDir);
    const tier1b = diffSemantics(SOURCE, canonicalDir);
    const tier3 = await invariants(await db());

    report('tier 1a  database round-trip (canonical vs export)', tier1a);
    report('tier 1b  model losslessness (original vs canonical)', tier1b);
    report('tier 3   invariants', tier3.problems);
    console.log(`\n${tier3.total} entries · ${tier3.refs} references · ${tier3.fts} FTS hits for "saxophone"`);

    const failed = tier1a.length + tier1b.length + tier3.problems.length;
    if (failed) process.exitCode = 1;
  },

  /** Tier 2: the rendered site against the old one, page by page. */
  async html() {
    const before = args[0] ?? path.resolve(REPO, '../timothymcallister.com/public');
    const after = args[1] ?? path.join(REPO, 'apps/www/dist/static');

    const { problems, report: rows } = compareSites(before, after);
    report('tier 2   every page the old site had', problems);

    console.log('\n  kept  words  links  imgs  url');
    for (const row of rows) {
      console.log(
        `  ${String(row.kept).padStart(3)}%  ${String(row.words).padStart(5)}  `
        + `${String(row.links).padStart(5)}  ${String(row.images).padStart(4)}  ${row.url}`
        + (row.sample.length ? `\n           lost: ${row.sample.join(', ')}` : ''),
      );
    }

    // `kept` is a rounded percentage: two words missing out of fifteen hundred
    // reads as 100%. "Complete" has to mean nothing missing at all.
    const complete = rows.filter((r) => !r.words && !r.links && !r.images).length;
    console.log(`\n${complete}/${rows.length} pages carry everything the old page did`);

    const order = compareOrder(before, after);
    console.log();
    report('tier 2b  the same things in the same order', order);

    const text = compareText(before, after);
    report('tier 2c  the same text, word for word', text);
    for (const [url, why] of Object.entries(EXPECTED_TEXT_DIFFERENCES)) console.log(`    (expected: ${url} — ${why})`);

    if (problems.length || order.length || text.length) process.exitCode = 1;
  },

  async inventory() {
    await import('./inventory.js');
  },
};

function report(label, problems) {
  if (!problems.length) return console.log(`✓ ${label}`);
  console.log(`✗ ${label} — ${problems.length}`);
  for (const p of problems.slice(0, 25)) console.log(`    ${p}`);
  if (problems.length > 25) console.log(`    … and ${problems.length - 25} more`);
}

const rel = (p) => path.relative(process.cwd(), p) || '.';

if (!commands[command]) {
  console.error(`usage: tmc-import <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}

await commands[command]();
process.exit(process.exitCode ?? 0);
