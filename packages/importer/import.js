// The tree into D1.
//
// Order is not cosmetic: the foreign keys are live, so a child cannot land before
// its parent. Pages reference each other through parent_id, which is why entries
// go in twice — once with parent_id null, then an update pass.

import { COLLECTIONS } from '@tmc/content/schema';
import { buildModel, readSingletons } from './model.js';

// Well under D1's 100-bound-parameter and 100 KB-per-statement caps, and under
// the 50-queries-per-invocation limit that applies on the free plan.
const CHUNK = 50;

/**
 * @param {any} db  a D1Database
 * @param {string} root
 * @param {(msg: string) => void} [log]
 */
export async function importTree(db, root, log = console.log) {
  const model = buildModel(root);
  const { site, assets } = readSingletons(root);

  if (model.ambiguous.length) {
    log(`${model.ambiguous.length} colliding slugs. The winner is the one the old site resolved to:`);
    for (const a of model.ambiguous) log(`  ${a.key} kept by ${a.winner}; ${a.renamed.join(', ')}`);
  }
  if (model.dropped.length) {
    log(`${model.dropped.length} explicitly-null or empty members dropped by the round trip:`);
    for (const d of model.dropped.slice(0, 20)) log(`  ${d}`);
    if (model.dropped.length > 20) log(`  … and ${model.dropped.length - 20} more`);
  }

  const statements = [];
  const add = (sql, ...params) => statements.push(db.prepare(sql).bind(...params));

  const ENTRY_COLS = [
    'id', 'collection', 'slug', 'filename', 'format', 'title', 'date', 'published',
    'sort_order', 'body', 'search_doc', 'extra', 'updated_at',
  ];
  const stamp = new Date(0).toISOString();

  for (const { id, rows } of model.records) {
    const e = rows.entry;
    add(
      `INSERT INTO entries (${ENTRY_COLS.join(', ')}) VALUES (${ENTRY_COLS.map(() => '?').join(', ')})`,
      id, e.collection, e.slug, e.filename, e.format, e.title, e.date, e.published,
      e.sort_order, e.body, e.search_doc, e.extra, stamp,
    );
  }
  await run(db, statements.splice(0), log, 'entries');

  // Second pass: every page a parent_id names now exists.
  for (const { id, rows } of model.records) {
    if (rows.entry.parent_id != null) {
      add('UPDATE entries SET parent_id = ? WHERE id = ?', rows.entry.parent_id, id);
    }
  }
  await run(db, statements.splice(0), log, 'parents');

  for (const { id, collection, rows } of model.records) {
    const table = COLLECTIONS[collection].detail;
    if (!table || !rows.detail) continue;
    const cols = Object.keys(rows.detail);
    add(
      `INSERT INTO ${table} (entry_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`,
      id, ...cols.map((c) => rows.detail[c]),
    );
  }
  await run(db, statements.splice(0), log, 'detail rows');

  for (const { id, rows } of model.records) {
    rows.heroQuotes.forEach((quoteId, position) => {
      add('INSERT INTO page_hero_quotes (page_id, position, quote_id) VALUES (?, ?, ?)', id, position, quoteId);
    });
  }
  await run(db, statements.splice(0), log, 'hero quotes');

  for (const { id, rows } of model.records) {
    for (const b of rows.blocks) {
      add(
        'INSERT INTO blocks (id, page_id, position, type, enabled, legacy_id, src, image, content) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        b.id, id, b.position, b.type, b.enabled, b.legacy_id, b.src, b.image, b.content,
      );
    }
  }
  await run(db, statements.splice(0), log, 'blocks');

  for (const { rows } of model.records) {
    for (const b of rows.blocks) {
      for (const r of b.refs) {
        add('INSERT INTO block_refs (block_id, position, entry_id, pull) VALUES (?, ?, ?, ?)',
          b.id, r.position, r.entry_id, r.pull);
      }
      for (const f of b.files) {
        add('INSERT INTO block_files (block_id, position, file, title) VALUES (?, ?, ?, ?)',
          b.id, f.position, f.file, f.title);
      }
      for (const p of b.photos) {
        add('INSERT INTO block_photos (block_id, position, asset) VALUES (?, ?, ?)',
          b.id, p.position, p.asset);
      }
    }
  }
  await run(db, statements.splice(0), log, 'block contents');

  for (const [key, meta] of Object.entries(assets ?? {})) {
    add('INSERT INTO assets (key, alt, focal_point, attribution) VALUES (?, ?, ?, ?)',
      key, meta?.alt ?? null, meta?.focal_point ?? null, meta?.attribution ?? null);
  }
  for (const [key, value] of Object.entries(site ?? {})) {
    add('INSERT INTO site (key, value) VALUES (?, ?)', key, String(value));
  }
  await run(db, statements.splice(0), log, 'assets and site');

  return model;
}

async function run(db, statements, log, label) {
  for (let i = 0; i < statements.length; i += CHUNK) {
    await db.batch(statements.slice(i, i + CHUNK));
  }
  log(`  ${String(statements.length).padStart(5)}  ${label}`);
}
