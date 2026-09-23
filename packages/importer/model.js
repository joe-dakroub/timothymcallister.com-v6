// The old content tree, read once and turned into rows.
//
// Everything downstream — import, export, canonicalise, verify — works from this,
// so there is one place that decides what a file becomes and one place that
// resolves a slug to an id.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { COLLECTIONS } from '@tmc/content/schema';
import { formatFromFilename, parseFile, slugFromFilename } from '@tmc/content/emit';
import { toRows } from '@tmc/content/rows';

/**
 * @param {string} root  the old repo's content/ directory
 */
export function readTree(root) {
  const files = [];

  for (const [name, c] of Object.entries(COLLECTIONS)) {
    const dir = path.join(root, c.dir);
    for (const filename of readdirSync(dir).sort()) {
      if (!/\.(md|yaml)$/.test(filename)) continue;
      // Format comes from the extension. The CMS picks it from body presence on
      // save, but on import the file is the truth: pages, performances,
      // recordings and composers-performers all mix the two.
      const format = formatFromFilename(filename);
      const raw = readFileSync(path.join(dir, filename), 'utf8');
      const { attrs, body } = parseFile(raw, format);

      // YAML 1.2's core schema has no timestamp type, which is the only reason
      // the 26 unquoted `date: 2027-05-15 19:30` values are safe to treat as
      // strings. Assert it rather than rely on it.
      if (attrs.date instanceof Date) {
        throw new Error(`${name}/${filename}: date parsed as a Date, not a string`);
      }

      files.push({ collection: name, filename, format, attrs, body, raw });
    }
  }

  return files;
}

/**
 * Ids, assigned by a stable sort so the import is re-runnable and two runs
 * produce identical rows. Then the slug index every reference resolves through.
 *
 * 20 slugs are ambiguous — 18 in performances, one in premieres, one in quotes.
 * They resolve the way the old build resolved them: it looked references up with
 * `Array.find` over the sorted collection, *after* unpublished entries had been
 * filtered out. So published wins first, then the collection's order. For
 * `chicago-tribune` that is the 2024-11-09 quote — the 2024-11-14 one carries
 * `published: false`, and giving it the slug hid the quote `viet-cuong` renders.
 */
export function buildIndex(files) {
  const ordered = [...files].sort((a, b) =>
    a.collection.localeCompare(b.collection) || a.filename.localeCompare(b.filename));

  ordered.forEach((f, i) => { f.id = i + 1; });

  const candidates = new Map();
  for (const f of ordered) {
    const key = `${f.collection}/${slugFromFilename(f.filename)}`;
    if (!candidates.has(key)) candidates.set(key, []);
    candidates.get(key).push(f);
  }

  const bySlug = new Map();
  const ambiguous = [];
  const taken = new Set([...candidates.keys()]);

  for (const [key, group] of candidates) {
    const base = key.slice(key.indexOf('/') + 1);

    // Published first, then the collection's own order.
    //
    // The old build filtered unpublished entries out *before* resolving a
    // reference, so a slug shared by a hidden entry and a visible one always
    // meant the visible one. Sorting by date alone gave `chicago-tribune` to a
    // hidden quote, and every page referencing it lost that quote — silently,
    // because the reference still resolved, just to something nothing renders.
    const order = sorterFor(COLLECTIONS[group[0].collection].sort);
    group.sort((a, b) =>
      (a.attrs.published === false) - (b.attrs.published === false) || order(a, b));

    // The winner keeps the slug every reference already means. The rest take the
    // -2, -3 the CMS would have given them had they been created through it —
    // `UNIQUE (collection, slug)` is worth more than preserving a collision that
    // made one of the two unreachable. Their filenames do not change, so the
    // round trip does not notice.
    group[0].slug = base;
    for (let i = 1; i < group.length; i++) {
      let n = 2;
      while (taken.has(`${group[i].collection}/${base}-${n}`)) n++;
      group[i].slug = `${base}-${n}`;
      taken.add(`${group[i].collection}/${group[i].slug}`);
    }

    if (group.length > 1) {
      ambiguous.push({
        key,
        winner: group[0].filename,
        renamed: group.slice(1).map((f) => `${f.filename} -> ${f.slug}`),
      });
    }
    bySlug.set(key, group[0].id);
  }

  const byId = new Map(ordered.map((f) => [f.id, f]));

  return { files: ordered, bySlug, byId, ambiguous };
}

function sorterFor(kind) {
  if (kind === 'date-desc') {
    return (a, b) => String(b.attrs.date ?? '').localeCompare(String(a.attrs.date ?? ''));
  }
  if (kind === 'order') return (a, b) => Number(a.attrs.order ?? 0) - Number(b.attrs.order ?? 0);
  return (a, b) => String(a.attrs.title ?? '').localeCompare(String(b.attrs.title ?? ''));
}

/**
 * The whole tree as rows. Fails loudly on a reference that does not resolve: a
 * full walk of the tree finds 684 references and no dangling one, so anything
 * unresolvable means the content changed and a human should look before the
 * migration turns a slug into an id and forgets what it was.
 *
 * @param {string} root
 */
export function buildModel(root) {
  const index = buildIndex(readTree(root));
  const resolveRef = (collection, slug) => {
    const id = index.bySlug.get(`${collection}/${slug}`);
    if (id === undefined) throw new Error(`unresolved reference ${collection}/${slug}`);
    return id;
  };

  const dropped = [];
  let blockId = 0;

  const records = index.files.map((f) => {
    let rows;
    try {
      rows = toRows(f.collection, f, resolveRef);
    } catch (err) {
      throw new Error(`${f.collection}/${f.filename}: ${err.message}`);
    }
    for (const b of rows.blocks) b.id = ++blockId;
    for (const path of rows.dropped) dropped.push(`${f.collection}/${f.filename}: ${path}`);
    return { ...f, rows };
  });

  const slugOf = (id) => {
    const f = index.byId.get(id);
    if (!f) throw new Error(`no entry with id ${id}`);
    return f.slug;
  };

  return { ...index, records, resolveRef, slugOf, dropped };
}

/** site.yaml and assets.yaml, which are singletons rather than collections. */
export function readSingletons(root) {
  const read = (name) => parseFile(readFileSync(path.join(root, name), 'utf8'), 'yaml').attrs;
  return { site: read('site.yaml'), assets: read('assets.yaml') };
}

export const exists = (p) => { try { return !!statSync(p); } catch { return false; } };
