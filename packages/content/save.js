// Writing an entry.
//
// The whole of it is `toRows` — the same mapping the importer used — followed by
// one `db.batch`. What it replaces in the old CMS is `getSha` → `getFile` → parse
// → merge → `emitFile` → a uniqueness walk → `putFile`, and on a rename a
// six-step blob/tree/commit/ref dance plus a reference manifest fetched over HTTP
// plus up to twenty referencing files rewritten in the same commit.
//
// Renaming is not an operation here. Nothing stores a slug but the entry itself.

import { COLLECTIONS, collectionOf } from './schema.js';
import { slugify } from './emit.js';
import { toRows } from './rows.js';

/** The CMS submits ids where the files stored slugs, so resolution is a cast. */
const asId = (_collection, value) => Number(value);

/**
 * @param {any} db
 * @param {{ id?: number|null, collection: string, attrs: Record<string, any>, body?: string }} input
 * @returns {Promise<{ id: number, slug: string, filename: string }>}
 */
export async function saveEntry(db, { id = null, collection, attrs, body = '' }) {
  const c = collectionOf(collection);
  const title = String(attrs.title ?? '').trim();
  if (!title) throw new SaveError('A title is required.', 'title');

  const existing = id
    ? await db.prepare('SELECT id, slug, filename, format FROM entries WHERE id = ?').bind(id).first()
    : null;
  if (id && !existing) throw new SaveError(`No entry with id ${id}.`);

  // A collection that supports both writes markdown only when there is a body,
  // and YAML otherwise. `c.formats[0]` is `'md'` for pages, performances,
  // recordings and composers-performers, so falling back to it renamed every
  // bodyless page from `.yaml` to `.md` the first time it was saved.
  const format = c.formats.length > 1
    ? (String(body).trim() ? 'md' : 'yaml')
    : c.formats[0];
  const slug = await uniqueSlug(db, collection, slugify(String(attrs.slug ?? title)), id);
  const filename = filenameFor(c, { slug, date: attrs.date, format });

  const rows = toRows(collection, { filename, format, attrs: { ...attrs, slug }, body }, asId);
  rows.entry.slug = slug;

  const entryId = id ?? await insertEntry(db, rows.entry);
  const statements = [];

  if (id) statements.push(updateEntry(db, id, rows.entry));

  if (c.detail) {
    // INSERT OR REPLACE rather than UPDATE: an entry may have had no detail row,
    // and a detail table with every column null is still the truth about it.
    const cols = Object.keys(rows.detail);
    statements.push(db.prepare(
      `INSERT OR REPLACE INTO ${c.detail} (entry_id, ${cols.join(', ')})
       VALUES (?, ${cols.map(() => '?').join(', ')})`,
    ).bind(entryId, ...cols.map((k) => rows.detail[k])));
  }

  statements.push(...replaceHeroQuotes(db, entryId, rows.heroQuotes));
  statements.push(...await replaceBlocks(db, entryId, rows.blocks));

  await db.batch(statements);
  return { id: entryId, slug, filename };
}

/**
 * The slug the entry will have. `UNIQUE (collection, slug)` is the real guard —
 * this only picks a name that will not hit it, the way the old CMS walked -2, -3
 * before writing a file. Two saves racing still ends in a constraint error rather
 * than a silent overwrite, which is the right order of preference.
 */
async function uniqueSlug(db, collection, base, id) {
  // The slug itself and its `-2`, `-3` siblings, by prefix — not `LIKE`. D1 caps
  // a LIKE pattern far below SQLite's default and refuses a longer one as "LIKE
  // or GLOB pattern too complex"; a link's slug runs to 63 characters, so saving
  // one was a 500 on D1 and nothing locally, where Miniflare keeps the default.
  const { results } = await db.prepare(
    `SELECT slug FROM entries
     WHERE collection = ? AND id IS NOT ? AND (slug = ? OR substr(slug, 1, ?) = ?)`,
  ).bind(collection, id, base, base.length + 1, `${base}-`).all();

  const taken = new Set(results.map((r) => r.slug));
  if (!taken.has(base)) return base;

  for (let n = 2; n <= 1000; n++) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
  throw new SaveError(`Could not find a free slug for “${base}”.`, 'slug');
}

/**
 * The name this entry would have on disk. Nothing reads the file system any more,
 * but the export does, and a tree whose names have drifted from its slugs is a
 * worse backup than one whose names still say what they hold.
 */
function filenameFor(c, { slug, date, format }) {
  const prefix = c.dated ? `${String(date ?? '').slice(0, 10)}-` : '';
  return `${prefix}${slug}.${format}`;
}

const ENTRY_COLUMNS = ['collection', 'slug', 'filename', 'format', 'title', 'date',
  'published', 'sort_order', 'parent_id', 'body', 'search_doc', 'extra'];

async function insertEntry(db, entry) {
  const { meta } = await db.prepare(
    `INSERT INTO entries (${ENTRY_COLUMNS.join(', ')}, updated_at)
     VALUES (${ENTRY_COLUMNS.map(() => '?').join(', ')}, ?)`,
  ).bind(...ENTRY_COLUMNS.map((k) => entry[k]), new Date().toISOString()).run();

  return meta.last_row_id;
}

function updateEntry(db, id, entry) {
  return db.prepare(
    `UPDATE entries SET ${ENTRY_COLUMNS.map((k) => `${k} = ?`).join(', ')}, updated_at = ?
     WHERE id = ?`,
  ).bind(...ENTRY_COLUMNS.map((k) => entry[k]), new Date().toISOString(), id);
}

function replaceHeroQuotes(db, pageId, quoteIds) {
  return [
    db.prepare('DELETE FROM page_hero_quotes WHERE page_id = ?').bind(pageId),
    ...quoteIds.map((quoteId, position) => db.prepare(
      'INSERT INTO page_hero_quotes (page_id, position, quote_id) VALUES (?, ?, ?)',
    ).bind(pageId, position, quoteId)),
  ];
}

/**
 * Blocks are replaced wholesale rather than diffed. Their ids are assigned here
 * instead of by AUTOINCREMENT because `block_refs` needs them in the same batch,
 * and a batch cannot read back a row it just wrote.
 */
async function replaceBlocks(db, pageId, blocks) {
  if (blocks.length === 0) {
    return [db.prepare('DELETE FROM blocks WHERE page_id = ?').bind(pageId)];
  }

  const top = await db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM blocks').first('n');
  const statements = [db.prepare('DELETE FROM blocks WHERE page_id = ?').bind(pageId)];

  blocks.forEach((block, i) => {
    const blockId = top + i + 1;
    statements.push(db.prepare(
      `INSERT INTO blocks (id, page_id, position, type, enabled, legacy_id, src, image, content)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(blockId, pageId, i, block.type, block.enabled, block.legacy_id,
      block.src, block.image, block.content));

    for (const ref of block.refs) {
      statements.push(db.prepare(
        'INSERT INTO block_refs (block_id, position, entry_id, pull) VALUES (?, ?, ?, ?)',
      ).bind(blockId, ref.position, ref.entry_id, ref.pull));
    }
    for (const file of block.files) {
      statements.push(db.prepare(
        'INSERT INTO block_files (block_id, position, file, title) VALUES (?, ?, ?, ?)',
      ).bind(blockId, file.position, file.file, file.title));
    }
    for (const photo of block.photos) {
      statements.push(db.prepare(
        'INSERT INTO block_photos (block_id, position, asset) VALUES (?, ?, ?)',
      ).bind(blockId, photo.position, photo.asset));
    }
  });

  return statements;
}

/**
 * Delete, with the reason when it is refused.
 *
 * The foreign keys already make a dangling reference impossible — this only
 * turns `FOREIGN KEY constraint failed` into a sentence naming what is in the
 * way. Checked before rather than caught after, because the check is one query
 * over a view and the message is the whole point.
 */
export async function deleteEntry(db, id) {
  const { results } = await db.prepare(
    `SELECT e.title, e.collection FROM incoming i JOIN entries e ON e.id = i.from_id
     WHERE i.to_id = ? LIMIT 5`,
  ).bind(id).all();

  if (results.length) {
    const names = results.map((r) => `“${r.title}”`).join(', ');
    throw new SaveError(`Still referenced by ${names}. Remove those references first.`);
  }

  await db.prepare('DELETE FROM entries WHERE id = ?').bind(id).run();
}

/**
 * Bulk order and nesting for the page tree, in one batch.
 *
 * @param {any} db
 * @param {{ id: number, sort_order: number, parent_id: number|null }[]} updates
 */
export async function reorder(db, updates) {
  if (!updates.length) return 0;

  assertNoCycles(updates);

  await db.batch(updates.map((u) => db.prepare(
    'UPDATE entries SET sort_order = ?, parent_id = ? WHERE id = ?',
  ).bind(u.sort_order, u.parent_id, u.id)));

  return updates.length;
}

/**
 * A page cannot be its own ancestor.
 *
 * The foreign key does not stop this — `parent_id` referencing `entries` is
 * satisfied perfectly well by a cycle. What a cycle does is make those pages
 * unreachable from any root, so the recursive CTE that builds the tree simply
 * stops returning them and they vanish from the interface with nothing logged.
 * Dragging a parent onto its own child is an easy way to ask for it.
 *
 * @param {{ id: number, parent_id: number|null }[]} updates
 */
function assertNoCycles(updates) {
  const parents = new Map(updates.map((u) => [u.id, u.parent_id]));

  for (const { id } of updates) {
    const seen = new Set([id]);
    for (let at = parents.get(id); at != null; at = parents.get(at)) {
      if (seen.has(at)) throw new SaveError('That would put a page inside itself.');
      seen.add(at);
      // A parent outside the submitted set cannot be part of a new cycle: only
      // the rows being written can have changed.
      if (!parents.has(at)) break;
    }
  }
}

/**
 * Something the editor did that cannot be done, phrased for the editor, and
 * the field it is about when there is one — so the editor can mark that field
 * without reading the sentence.
 */
export class SaveError extends Error {
  /**
   * @param {string} message
   * @param {string} [field] the form field at fault, or '' for none
   */
  constructor(message, field = '') {
    super(message);
    this.field = field;
  }
}

export { COLLECTIONS };
