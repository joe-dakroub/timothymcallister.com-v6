// D1 back out to files. The inverse of import.js, and the thing that makes the
// migration checkable rather than merely plausible.
//
// Nine queries, no joins: the tree is 436 KB and holding all of it costs less
// than issuing a query per entry.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emitFile } from '@tmc/content/emit';
import { fromRows } from '@tmc/content/rows';
import { COLLECTIONS } from '@tmc/content/schema';

const DETAIL_TABLES = [...new Set(Object.values(COLLECTIONS).map((c) => c.detail).filter(Boolean))];

/**
 * @param {any} db  a D1Database
 * @param {string} outDir
 */
export async function exportTree(db, outDir) {
  const all = async (sql) => (await db.prepare(sql).all()).results;

  const entries = await all('SELECT * FROM entries');
  const heroQuotes = await all('SELECT * FROM page_hero_quotes ORDER BY page_id, position');
  const blocks = await all('SELECT * FROM blocks ORDER BY page_id, position');
  const blockRefs = await all('SELECT * FROM block_refs ORDER BY block_id, position');
  const blockFiles = await all('SELECT * FROM block_files ORDER BY block_id, position');
  const blockPhotos = await all('SELECT * FROM block_photos ORDER BY block_id, position');

  const detail = new Map();
  for (const table of DETAIL_TABLES) {
    for (const row of await all(`SELECT * FROM ${table}`)) detail.set(`${table}/${row.entry_id}`, row);
  }

  const slugById = new Map(entries.map((e) => [e.id, e.slug]));
  const slugOf = (id) => {
    const slug = slugById.get(id);
    if (slug === undefined) throw new Error(`no entry with id ${id}`);
    return slug;
  };

  const group = (rows, key) => {
    const out = new Map();
    for (const row of rows) {
      if (!out.has(row[key])) out.set(row[key], []);
      out.get(row[key]).push(row);
    }
    return out;
  };

  const heroByPage = group(heroQuotes, 'page_id');
  const blocksByPage = group(blocks, 'page_id');
  const refsByBlock = group(blockRefs, 'block_id');
  const filesByBlock = group(blockFiles, 'block_id');
  const photosByBlock = group(blockPhotos, 'block_id');

  for (const name of Object.keys(COLLECTIONS)) {
    mkdirSync(path.join(outDir, COLLECTIONS[name].dir), { recursive: true });
  }

  for (const entry of entries) {
    const c = COLLECTIONS[entry.collection];
    const file = fromRows(entry.collection, {
      entry,
      detail: c.detail ? detail.get(`${c.detail}/${entry.id}`) ?? null : null,
      heroQuotes: (heroByPage.get(entry.id) ?? []).map((r) => r.quote_id),
      blocks: (blocksByPage.get(entry.id) ?? []).map((b) => ({
        ...b,
        refs: refsByBlock.get(b.id) ?? [],
        files: filesByBlock.get(b.id) ?? [],
        photos: photosByBlock.get(b.id) ?? [],
      })),
    }, slugOf);

    writeFileSync(path.join(outDir, c.dir, entry.filename), emitFile(file.attrs, file.body, file.format));
  }

  return entries.length;
}
