// The mapping between a content record and its rows, both directions.
//
// `toRows` is what the importer and the CMS's save path both use; `fromRows` is
// what the exporter and the round-trip verifier use. Writing them as inverses in
// one file is the point: a field added to `schema.js` and handled in only one
// direction fails the round trip immediately rather than quietly on cutover.
//
// One normalisation happens here and nowhere else: **an explicitly-null or empty
// member is not written back out**, and a container left with no members is
// dropped. 13 page files carry `hero_image: { image: null, quotes: [] }` today,
// and after a round trip they carry no `hero_image` at all. Nothing reads the
// difference — the site does `hero_image?.image` either way — but it is a real
// change to the bytes, so the importer counts it and the verifier reports it.

import { BLOCK_TYPES, collectionOf } from './schema.js';
import { dateFromFilename, slugFromFilename } from './emit.js';

/** @param {Record<string, any>} obj @param {string} path */
function getDeep(obj, path) {
  let cur = /** @type {any} */ (obj);
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

/** @param {Record<string, any>} obj @param {string} path */
function deleteDeep(obj, path) {
  const parts = path.split('.');
  let cur = /** @type {any} */ (obj);
  for (let i = 0; i < parts.length - 1; i++) {
    cur = cur?.[parts[i]];
    if (!cur || typeof cur !== 'object') return;
  }
  delete cur[parts.at(-1)];
}

/**
 * What a reference item points at. The files wrote a slug, or `{ slug, pull }`
 * for the two pull quotes; the CMS form submits an id, or `{ slug: id, pull }`.
 * Only the object case needs unwrapping — reading `.slug` off a number gave
 * `undefined`, and the resolver turned that into NaN rather than an error.
 */
const refValue = (item) => (item !== null && typeof item === 'object' ? item.slug : item);

/** Empty for the purpose of "do not write this back out". `0` and `false` are not. */
const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

/** @param {unknown} v @param {string} [kind] */
function toColumn(v, kind) {
  if (blank(v) && kind !== 'published') return null;
  if (kind === 'int') return Number(v);
  if (kind === 'real') return Number(v); // 26 files quote their lat/lng; Number() takes both
  if (kind === 'bool') return v === true || v === 'true' ? 1 : 0;
  if (kind === 'published') return v === false ? 0 : 1;
  return typeof v === 'string' ? v : String(v);
}

/**
 * A content record as it exists on disk, into the rows that hold it.
 *
 * @param {string} name
 * @param {{ filename: string, format: 'md'|'yaml', attrs: Record<string, any>, body: string }} file
 * @param {(collection: string, slug: string) => number} resolveRef
 * @returns {{ entry: Record<string, any>, detail: Record<string, any>|null,
 *             heroQuotes: number[], blocks: any[], dropped: string[] }}
 */
export function toRows(name, file, resolveRef) {
  const c = collectionOf(name);
  const rest = structuredClone(file.attrs);
  const dropped = [];

  const entry = {
    collection: name,
    // Normally derived from the filename. The importer passes one explicitly for
    // the 20 entries whose derived slug collides with another in the same
    // collection; the filename is untouched either way, so the round trip is not
    // affected by the disambiguation.
    slug: file.slug ?? slugFromFilename(file.filename),
    filename: file.filename,
    format: file.format,
    title: '',
    date: c.dated ? dateFromFilename(file.filename) || null : null,
    published: 1,
    sort_order: null,
    parent_id: null,
    body: file.body,
    search_doc: searchDocOf(c, file.attrs, file.body),
    extra: '{}',
  };
  const detail = c.detail ? {} : null;
  let heroQuotes = [];
  let blocks = [];

  for (const [path, field] of Object.entries(c.fields)) {
    const value = getDeep(rest, path);
    const present = value !== undefined;
    deleteDeep(rest, path);

    if (field.child === 'blocks') {
      blocks = present ? toBlocks(value, resolveRef) : [];
      continue;
    }
    if (field.child === 'page_hero_quotes') {
      if (present && Array.isArray(value) && value.length === 0) dropped.push(path);
      heroQuotes = (present ? value : []).map((q) => resolveRef(field.ref, refValue(q)));
      continue;
    }

    const [table, column] = field.col.split('.');
    const stored = field.ref && !blank(value) ? resolveRef(field.ref, String(value))
      : toColumn(value, field.kind);

    if (present && stored === null && field.kind !== 'published') dropped.push(path);
    if (table === 'entries') entry[column] = stored;
    else detail[column] = stored;
  }

  // The entry's own identity, not a leftover. It is a column on `entries` and
  // the CMS submits it as an ordinary field, so without this it fell through to
  // `extra` and the exporter wrote a `slug:` key into a file that never had one
  // — on every save, for every collection.
  delete rest.slug;

  // Whatever the registry does not name. Containers emptied by the loop above are
  // not leftovers — they held modelled fields and nothing else.
  prune(rest);
  entry.extra = JSON.stringify(rest);

  return { entry, detail, heroQuotes, blocks, dropped };
}

/** @param {any[]} list @param {(collection: string, slug: string) => number} resolveRef */
function toBlocks(list, resolveRef) {
  return (list ?? []).map((block, position) => {
    const type = BLOCK_TYPES[block?.type];
    if (!type) throw new Error(`Unknown optional_content type: ${JSON.stringify(block?.type)}`);

    const row = {
      position,
      type: block.type,
      enabled: block.enabled === false ? 0 : 1,
      legacy_id: block.id ?? null,
      src: null,
      image: null,
      content: null,
      refs: [],
      files: [],
      photos: [],
    };

    for (const [key, column] of Object.entries(type.cols ?? {})) {
      row[column] = blank(block[key]) ? null : String(block[key]);
    }

    if (type.refs) {
      row.refs = (block[type.refs.key] ?? []).map((item, i) => ({
        position: i,
        entry_id: resolveRef(type.refs.ref, refValue(item)),
        pull: typeof item === 'object' && item?.pull === true ? 1 : 0,
      }));
    }

    if (type.rows) {
      const target = type.rows.table === 'block_files' ? 'files' : 'photos';
      row[target] = (block[type.rows.key] ?? []).map((item, i) => {
        // photo_downloads holds bare asset paths; file_downloads holds { file, title }.
        const values = typeof item === 'string' ? { [type.rows.cols[0]]: item } : item;
        return { position: i, ...Object.fromEntries(type.rows.cols.map((k) => [k, values[k] ?? null])) };
      });
    }

    return row;
  });
}

/** Drop empty objects and blank leaves, so `extra` holds only what is really there. */
function prune(obj) {
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      prune(v);
      if (Object.keys(v).length === 0) delete obj[k];
    } else if (blank(v)) {
      delete obj[k];
    }
  }
}

/**
 * Everything a search should match, flattened. The FTS table indexes `title` and
 * `body` as their own columns, so this is the collection's other text: a venue, a
 * publication, an organisation. It reproduces what the old build wrote into
 * _search-index.json, which is why searching for "Carnegie Hall" still works.
 *
 * @param {import('./schema.js').Collection} c
 */
function searchDocOf(c, attrs, body) {
  return c.searchable
    .map((path) => getDeep(attrs, path))
    .filter((v) => typeof v === 'string' && v)
    .join(' ');
}

/**
 * The rows back into the record they came from. The inverse of `toRows`, modulo
 * the one normalisation described at the top of this file.
 *
 * @param {string} name
 * @param {{ entry: Record<string, any>, detail: Record<string, any>|null,
 *           heroQuotes: number[], blocks: any[] }} rows
 * @param {(id: number) => string} slugOf
 * @returns {{ attrs: Record<string, any>, body: string, format: 'md'|'yaml', filename: string }}
 */
export function fromRows(name, rows, slugOf) {
  const c = collectionOf(name);
  const { entry, detail } = rows;
  const extra = JSON.parse(entry.extra || '{}');
  const attrs = {};

  // Built in `order`, and within a container in the order the registry declares
  // its members — so the output needs no reordering pass and cannot disagree with
  // one. Keys the registry does not name follow, in the order they were read.
  for (const key of c.order) {
    const nested = Object.keys(c.fields).filter((p) => p.startsWith(`${key}.`));

    if (nested.length > 0) {
      const container = {};
      for (const path of nested) {
        const value = valueFor(c.fields[path], path, rows, slugOf);
        if (!blank(value)) container[path.slice(key.length + 1)] = value;
      }
      Object.assign(container, extra[key] ?? {});
      delete extra[key];
      if (Object.keys(container).length > 0) attrs[key] = container;
      continue;
    }

    const field = c.fields[key];
    if (!field) continue;

    if (field.kind === 'published') {
      // Only ever written when false: writing `published: true` would add a key
      // to 1,455 files that never had one.
      if (entry.published === 0) attrs.published = false;
      continue;
    }

    const value = valueFor(field, key, rows, slugOf);
    if (!blank(value)) attrs[key] = value;
  }

  for (const [k, v] of Object.entries(extra)) attrs[k] = v;

  return {
    attrs,
    body: entry.body ?? '',
    format: entry.format,
    filename: entry.filename,
  };
}

function valueFor(field, path, rows, slugOf) {
  if (field.child === 'blocks') return fromBlocks(rows.blocks, slugOf);
  if (field.child === 'page_hero_quotes') return rows.heroQuotes.map(slugOf);

  const [table, column] = field.col.split('.');
  const raw = table === 'entries' ? rows.entry[column] : rows.detail?.[column];
  if (raw == null) return undefined;
  if (field.ref) return slugOf(raw);
  if (field.kind === 'bool') return raw === 1;
  if (field.kind === 'int') return Number(raw);
  if (field.kind === 'real') return Number(raw);
  return raw;
}

function fromBlocks(blocks, slugOf) {
  return (blocks ?? []).map((row) => {
    const type = BLOCK_TYPES[row.type];
    const block = { id: row.legacy_id, type: row.type, enabled: row.enabled === 1 };

    for (const key of type.payload) {
      if (type.cols?.[key]) {
        const v = row[type.cols[key]];
        if (!blank(v)) block[key] = v;
        continue;
      }
      if (type.refs?.key === key) {
        block[key] = (row.refs ?? []).map((r) =>
          r.pull === 1 ? { slug: slugOf(r.entry_id), pull: true } : slugOf(r.entry_id));
        continue;
      }
      if (type.rows?.key === key) {
        const list = type.rows.table === 'block_files' ? row.files : row.photos;
        block[key] = (list ?? []).map((item) =>
          type.rows.cols.length === 1
            ? item[type.rows.cols[0]]
            : Object.fromEntries(type.rows.cols.filter((k) => item[k] != null).map((k) => [k, item[k]])));
      }
    }

    if (block.id == null) delete block.id;
    return block;
  });
}
