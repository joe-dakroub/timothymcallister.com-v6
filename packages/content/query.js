// Every query the CMS and the site make, as plain functions over a D1 database.
//
// `db` is always the first argument and is never resolved here. That is what lets
// one module serve three runtimes: workerd hands it `env.DB`, the dev server and
// the importer hand it Miniflare's, and the site build hands it the REST adapter.
// All three are the same shape.

import { COLLECTIONS, collectionOf } from './schema.js';

/** How many entries each collection holds, and how many are hidden. */
export async function collectionCounts(db) {
  const { results } = await db.prepare(
    `SELECT collection, COUNT(*) AS total, SUM(CASE WHEN published = 0 THEN 1 ELSE 0 END) AS hidden
     FROM entries GROUP BY collection`,
  ).all();

  const byName = new Map(results.map((r) => [r.collection, r]));

  // Driven by the registry rather than by what the database happens to hold, so a
  // collection with no entries is listed as empty instead of missing.
  return Object.keys(COLLECTIONS).map((collection) => ({
    collection,
    total: byName.get(collection)?.total ?? 0,
    hidden: byName.get(collection)?.hidden ?? 0,
  }));
}

const ORDER_BY = {
  'date-desc': 'e.date DESC, e.title',
  title: 'e.title',
  order: 'e.sort_order, e.title',
};

/**
 * One page of a collection. `q` narrows it through the FTS index; without it the
 * ordering is the site's own, so the list reads the way the site reads.
 *
 * @param {any} db
 * @param {{ collection: string, page?: number, size?: number, q?: string }} opts
 */
export async function listEntries(db, { collection, page = 1, size = 25, q = '' }) {
  const c = collectionOf(collection);
  const limit = Math.min(100, Math.max(1, size));
  const offset = (Math.max(1, page) - 1) * limit;
  const term = q.trim();

  // Positional, not numbered, and each statement binds exactly what it names.
  // Numbering them shared a list between the two, and the count — which never
  // mentions the limit or the offset — was handed three bindings for one
  // placeholder. D1 rejects that, but only on the branch with no search term,
  // because a `?4` in the other one made the arithmetic come out right.
  const filter = term
    ? 'e.collection = ? AND e.id IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH ?)'
    : 'e.collection = ?';

  const scope = term ? [collection, ftsQuery(term)] : [collection];

  const extra = listColumns(c);

  const [rows, count] = await db.batch([
    db.prepare(
      `SELECT e.id, e.slug, e.title, e.date, e.published${extra.select}
       FROM entries e${extra.joins} WHERE ${filter}
       ORDER BY ${ORDER_BY[c.sort]} LIMIT ? OFFSET ?`,
    ).bind(...scope, limit, offset),
    db.prepare(`SELECT COUNT(*) AS n FROM entries e WHERE ${filter}`).bind(...scope),
  ]);

  const total = count.results[0].n;
  return { entries: rows.results, total, page, size: limit, pages: Math.ceil(total / limit) };
}

/** What `id, slug, title, date, published` does not already cover. */
const ALWAYS = new Set(['id', 'slug', 'title', 'date', 'published']);

/**
 * The rest of a collection's index columns, as SQL.
 *
 * The old admin declared these per collection in fourteen HTML shells and read
 * them out of a JSON list call. They are in the registry now, which means the
 * join is derived: a detail column joins the detail table, a reference joins
 * `entries` again and takes the title, because a list showing an id would be
 * showing the wrong thing.
 *
 * @param {import('./schema.js').Collection} c
 */
function listColumns(c) {
  const select = [];
  const joins = [];
  let refs = 0;

  for (const path of c.list) {
    if (ALWAYS.has(path)) continue;

    const field = c.fields[path];
    const [table, column] = field?.col?.split('.') ?? [];
    if (!column) continue;

    const source = table === 'entries' ? `e.${column}` : `d.${column}`;

    if (field.ref) {
      const alias = `r${refs++}`;
      joins.push(`LEFT JOIN entries ${alias} ON ${alias}.id = ${source}`);
      select.push(`${alias}.title AS "${path}"`);
    } else {
      select.push(`${source} AS "${path}"`);
    }
  }

  // One join for the detail table, however many of its columns are listed.
  if (select.some((s) => s.startsWith('d.')) || joins.some((j) => j.includes('d.'))) {
    joins.unshift(`LEFT JOIN ${c.detail} d ON d.entry_id = e.id`);
  }

  return {
    select: select.length ? `, ${select.join(', ')}` : '',
    joins: joins.length ? ` ${joins.join(' ')}` : '',
  };
}

/**
 * A user's words, as an FTS5 query. Every term is quoted, so a stray `"` or a
 * bare `NEAR` is a search for that text rather than a syntax error thrown at
 * someone who typed a title. The last term gets a prefix `*` so results narrow
 * as they type.
 */
export function ftsQuery(input) {
  const terms = input.trim().split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"`);
  if (terms.length === 0) return '""';
  return [...terms.slice(0, -1), `${terms.at(-1)}*`].join(' ');
}

/** Search every collection at once — what the sidebar's search box asks for. */
export async function search(db, q, limit = 20) {
  if (q.trim().length < 2) return [];

  const { results } = await db.prepare(
    `SELECT e.id, e.collection, e.slug, e.title, e.published,
            snippet(entries_fts, 1, '<mark>', '</mark>', '…', 12) AS excerpt
     FROM entries_fts f
     JOIN entries e ON e.id = f.rowid
     WHERE entries_fts MATCH ?1
     ORDER BY rank LIMIT ?2`,
  ).bind(ftsQuery(q), limit).all();

  return results;
}

/**
 * One entry and everything hanging off it, in the shape `fromRows` reads.
 *
 * Seven queries rather than one join: a join across five child tables multiplies
 * the rows and then has to be unpicked, and the entry is one row.
 *
 * @param {any} db
 * @param {number} id
 */
export async function getEntry(db, id) {
  const entry = await db.prepare('SELECT * FROM entries WHERE id = ?1').bind(id).first();
  if (!entry) return null;

  const c = collectionOf(entry.collection);
  const all = async (sql, ...params) => (await db.prepare(sql).bind(...params).all()).results;

  const detail = c.detail
    ? await db.prepare(`SELECT * FROM ${c.detail} WHERE entry_id = ?1`).bind(id).first()
    : null;

  const heroQuotes = await all(
    'SELECT quote_id FROM page_hero_quotes WHERE page_id = ?1 ORDER BY position', id);

  const blockRows = await all('SELECT * FROM blocks WHERE page_id = ?1 ORDER BY position', id);
  const ids = blockRows.map((b) => b.id);
  const children = ids.length
    ? await Promise.all([
      all(`SELECT * FROM block_refs WHERE block_id IN (${ids.map(() => '?').join(',')}) ORDER BY block_id, position`, ...ids),
      all(`SELECT * FROM block_files WHERE block_id IN (${ids.map(() => '?').join(',')}) ORDER BY block_id, position`, ...ids),
      all(`SELECT * FROM block_photos WHERE block_id IN (${ids.map(() => '?').join(',')}) ORDER BY block_id, position`, ...ids),
    ])
    : [[], [], []];

  const blocks = blockRows.map((b) => ({
    ...b,
    refs: children[0].filter((r) => r.block_id === b.id),
    files: children[1].filter((r) => r.block_id === b.id),
    photos: children[2].filter((r) => r.block_id === b.id),
  }));

  return {
    entry,
    detail,
    heroQuotes: heroQuotes.map((r) => r.quote_id),
    blocks,
  };
}

/**
 * Slug and title for a set of ids, so a reference can be shown as the thing it
 * names rather than as the slug that happens to identify it.
 *
 * @param {any} db
 * @param {number[]} ids
 */
export async function labelsFor(db, ids) {
  const unique = [...new Set(ids.filter((id) => id != null))];
  if (unique.length === 0) return new Map();

  const rows = [];
  // D1 allows 100 bound parameters per query, so a page referencing more than
  // that is split rather than failing at the edge with an opaque message.
  for (let i = 0; i < unique.length; i += 90) {
    const slice = unique.slice(i, i + 90);
    const { results } = await db.prepare(
      `SELECT id, collection, slug, title FROM entries WHERE id IN (${slice.map(() => '?').join(',')})`,
    ).bind(...slice).all();
    rows.push(...results);
  }

  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Every page, depth-first, in menu order. One recursive CTE replaces loading all
 * 29 files to work out who the parents are.
 */
/**
 * Every page, nested, in the order the tree draws them.
 *
 * `order:` is what the tree sorts by, and Home and Biography both carry 0 — so
 * the tie fell to the title and the site's front page sat second. The tie is
 * broken by `slug <> 'home'`, which is the same test `snapshot.js` and the
 * site's `pages.js` already use for "this page is `/`". A page with an explicit
 * order still wins over it: this decides a draw, it does not pin Home to the
 * top.
 */
export async function pageTree(db) {
  const { results } = await db.prepare(
    `WITH RECURSIVE tree(id, parent_id, title, menu_title, slug, published, sort_order, depth, path) AS (
       SELECT e.id, e.parent_id, e.title, p.menu_title, e.slug, e.published, e.sort_order, 0,
              printf('%08d/%d/%s', COALESCE(e.sort_order, 0), e.slug <> 'home', e.title)
         FROM entries e LEFT JOIN pages p ON p.entry_id = e.id
        WHERE e.collection = 'pages' AND e.parent_id IS NULL
       UNION ALL
       SELECT e.id, e.parent_id, e.title, p.menu_title, e.slug, e.published, e.sort_order, tree.depth + 1,
              tree.path || '/' || printf('%08d/%d/%s', COALESCE(e.sort_order, 0), e.slug <> 'home', e.title)
         FROM entries e
         LEFT JOIN pages p ON p.entry_id = e.id
         JOIN tree ON e.parent_id = tree.id
     )
     SELECT id, parent_id, title, menu_title, slug, published, sort_order, depth FROM tree ORDER BY path`,
  ).all();

  return results;
}

/**
 * Everything pointing at an entry. A view, so nothing maintains it and nothing
 * can be wrong about it — and the reason the CMS can say why a delete is refused
 * instead of surfacing a constraint error.
 */
export async function incomingRefs(db, id) {
  const { results } = await db.prepare(
    `SELECT i.site, e.id, e.collection, e.title
     FROM incoming i JOIN entries e ON e.id = i.from_id
     WHERE i.to_id = ?1 ORDER BY e.collection, e.title`,
  ).bind(id).all();

  return results;
}

/**
 * Every entry that points at an R2 key.
 *
 * There is no foreign key to follow: an asset is a string in a column, not a row
 * in `entries`, so `incoming` knows nothing about it. This is the list of columns
 * that hold one, taken from the schema rather than guessed — nine on the
 * per-collection tables and three under a page's blocks.
 *
 * One statement per column rather than a `UNION ALL`, because **D1 allows at most
 * 5 terms in a compound SELECT** and there are twelve. `batch` sends them in one
 * round trip anyway.
 *
 * @param {any} db
 * @param {string} key  the R2 object key
 * @returns {Promise<{ id: number, collection: string, title: string, field: string }[]>}
 */
export async function assetUses(db, key) {
  const columns = [
    ['pages', 'icon', 'Icon'],
    ['pages', 'hero_image', 'Hero image'],
    ['recordings', 'album_artwork', 'Album artwork'],
    ['recordings', 'album_audio_sample', 'Audio sample'],
    ['premiere_categories', 'icon', 'Icon'],
    ['composers_performers', 'image', 'Image'],
    ['live_excerpts', 'audio_sample', 'Audio sample'],
    ['contacts', 'image', 'Image'],
    ['social_links', 'icon', 'Icon'],
  ];

  const statements = columns.map(([table, column]) =>
    db.prepare(
      `SELECT e.id, e.collection, e.title FROM ${table} t
       JOIN entries e ON e.id = t.entry_id WHERE t.${column} = ?1`,
    ).bind(key),
  );

  // A block belongs to a page, so what a block points at, that page points at.
  statements.push(
    db.prepare(
      `SELECT e.id, e.collection, e.title FROM blocks b
       JOIN entries e ON e.id = b.page_id WHERE b.image = ?1`,
    ).bind(key),
    db.prepare(
      `SELECT e.id, e.collection, e.title FROM block_files f
       JOIN blocks b ON b.id = f.block_id
       JOIN entries e ON e.id = b.page_id WHERE f.file = ?1`,
    ).bind(key),
    db.prepare(
      `SELECT e.id, e.collection, e.title FROM block_photos p
       JOIN blocks b ON b.id = p.block_id
       JOIN entries e ON e.id = b.page_id WHERE p.asset = ?1`,
    ).bind(key),
  );

  // A picture inside a body — a news entry's, which the editor's Image button
  // writes as markdown — is a key in the text, not in a column. `instr`, not
  // LIKE, which D1 refuses for a pattern this long. A key is a folder and a
  // UUID, so it is never part of another key.
  statements.push(
    db.prepare('SELECT id, collection, title FROM entries WHERE instr(body, ?1) > 0').bind(key),
  );

  const fields = [...columns.map(([, , label]) => label), 'Block image', 'File downloads', 'Photo downloads', 'Body'];
  const answers = await db.batch(statements);

  /** @type {Map<string, any>} */
  const uses = new Map();
  answers.forEach((answer, i) => {
    for (const row of answer.results ?? []) {
      // One row per entry and field: a page can carry the same file twice, and
      // saying so twice helps nobody.
      uses.set(`${row.id}:${fields[i]}`, { ...row, field: fields[i] });
    }
  });

  return [...uses.values()].sort((a, b) =>
    a.collection.localeCompare(b.collection) || String(a.title).localeCompare(String(b.title)));
}
