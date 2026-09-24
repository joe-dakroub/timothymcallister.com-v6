// The whole site, in one read.
//
// `transclude-build` runs every page loader independently, eight at a time, with
// no shared context. A loader that queried for what its page needs would issue
// hundreds of round trips — and against the REST adapter used in CI, hundreds of
// HTTPS requests. So this loads everything once and memoises it for the life of
// the process, which is what `build.ts`'s `loadContext()` did.
//
// It is cheap because the content is small: 1,470 entries, 436 KB of source. One
// SELECT per table, seventeen in total, under a megabyte.

import { COLLECTIONS } from './schema.js';

const DETAIL_TABLES = [...new Set(Object.values(COLLECTIONS).map((c) => c.detail).filter(Boolean))];

// On `globalThis`, not in a module variable. The build has two copies of this
// module in one process: the one inlined in `dist/server/entry.js`, which the
// pages read, and the one `transclude.config.js` imports for the sitemap. With
// a variable each had its own memo, so the sitemap read the whole site a second
// time — after the build's local D1 had shut itself down for being idle, when
// the last pages were waiting on YouTube. One symbol is one slot however many
// copies there are.
const SLOT = Symbol.for('tmc.snapshot');
const memo = /** @type {{ [SLOT]?: Promise<any> | null }} */ (globalThis);

/**
 * @param {any} db
 * @returns {Promise<any>}
 */
export function loadSnapshot(db) {
  memo[SLOT] ??= read(db);
  return memo[SLOT];
}

/** For tests, and for a build that has to see a change it just made. */
export function forgetSnapshot() {
  memo[SLOT] = null;
}

async function read(db) {
  const all = async (sql) => (await db.prepare(sql).all()).results;

  const [entries, heroQuotes, blocks, blockRefs, blockFiles, blockPhotos, assets, site] =
    await Promise.all([
      all('SELECT * FROM entries WHERE published = 1'),
      all('SELECT * FROM page_hero_quotes ORDER BY page_id, position'),
      all('SELECT * FROM blocks WHERE enabled = 1 ORDER BY page_id, position'),
      all('SELECT * FROM block_refs ORDER BY block_id, position'),
      all('SELECT * FROM block_files ORDER BY block_id, position'),
      all('SELECT * FROM block_photos ORDER BY block_id, position'),
      all('SELECT * FROM assets'),
      all('SELECT * FROM site'),
    ]);

  const detail = new Map();
  for (const table of DETAIL_TABLES) {
    for (const row of await all(`SELECT * FROM ${table}`)) detail.set(`${table}/${row.entry_id}`, row);
  }

  // An unpublished entry is not in `entries`, so anything referencing one has a
  // reference to nothing. That is the same as the old build, where a dangling
  // reference rendered as an absence — but here it is knowable, so it is dropped
  // deliberately rather than by an undefined slipping through a template.
  const byId = new Map();
  for (const entry of entries) {
    const c = COLLECTIONS[entry.collection];
    byId.set(entry.id, {
      ...entry,
      ...(c.detail ? stripEntryId(detail.get(`${c.detail}/${entry.id}`)) : null),
      published: entry.published === 1,
    });
  }

  const live = (id) => byId.get(id);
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

  for (const entry of byId.values()) {
    if (entry.collection !== 'pages') continue;

    entry.hero = {
      image: entry.hero_image ?? null,
      position: entry.hero_position ?? null,
      quotes: (heroByPage.get(entry.id) ?? []).map((r) => live(r.quote_id)).filter(Boolean),
    };

    entry.blocks = (blocksByPage.get(entry.id) ?? []).map((block) => ({
      type: block.type,
      src: block.src,
      image: block.image,
      content: block.content,
      refs: (refsByBlock.get(block.id) ?? [])
        .map((r) => ({ entry: live(r.entry_id), pull: r.pull === 1 }))
        .filter((r) => r.entry),
      files: filesByBlock.get(block.id) ?? [],
      photos: (photosByBlock.get(block.id) ?? []).map((p) => p.asset),
    }));
  }

  // Every reference an entry holds, resolved. A template asking for
  // `recording.producer.title` should not have to know it was a foreign key.
  for (const entry of byId.values()) {
    const c = COLLECTIONS[entry.collection];
    for (const [path, field] of Object.entries(c.fields)) {
      if (!field.ref || !field.col) continue;
      const column = field.col.split('.')[1];
      entry[path.split('.').at(-1)] = live(entry[column]) ?? null;
    }
  }

  const of = (collection) => [...byId.values()].filter((e) => e.collection === collection);
  // The site's order, which is not always the CMS list's: `siteSort` where v5's
  // build ordered a collection differently from the admin's list, `sort` where
  // the two agree.
  const sorted = (collection) => {
    const c = COLLECTIONS[collection];
    return of(collection).sort(sorterFor(c.siteSort ?? c.sort));
  };

  const pages = new Map(of('pages').map((page) => [page.slug, page]));
  for (const page of pages.values()) page.parent = page.parent_id ? byId.get(page.parent_id) : null;

  return {
    byId,
    site: Object.fromEntries(site.map((row) => [row.key, row.value])),
    assets: new Map(assets.map((row) => [row.key, row])),

    pages,
    // Every page in menu order, roots first, each followed by its children.
    menu: menuOrder([...pages.values()]),

    news: sorted('news'),
    performances: sorted('performances'),
    recordings: sorted('recordings'),
    quotes: sorted('quotes'),
    premieres: sorted('premieres'),
    premiereCategories: sorted('premiere-categories'),
    composers: sorted('composers-performers'),
    producers: sorted('producers'),
    links: sorted('links'),
    liveExcerpts: sorted('live-excerpts'),
    contacts: sorted('contacts'),
    socialLinks: sorted('social-links'),
  };
}

function stripEntryId(row) {
  if (!row) return null;
  const { entry_id: _ignored, ...rest } = row;
  return rest;
}

/**
 * Ties break on slug, always.
 *
 * Quotes share dates — the hero shows the seven most recent, and with 149 quotes
 * several of them tie at the boundary. Left to the order the rows happened to
 * arrive in, which seven appear would change between builds for no reason anyone
 * could see. The old build had the same problem and settled it by directory
 * order, which is not a reason either; this at least never moves.
 */
function sorterFor(kind) {
  const bySlug = (a, b) => String(a.slug).localeCompare(String(b.slug));
  // v5 read each collection's directory in name order and sorted stably, so a
  // tie kept file order.
  const byFile = (a, b) => String(a.filename).localeCompare(String(b.filename));

  // A tie on the date keeps file order, both ways round — which is how the live
  // site orders two applause quotes dated 2022-04-09: J. Kosman's file,
  // `2022-04-09-j-kosman.md`, before Harvey Steiman's, `harvey-steiman.md`.
  if (kind === 'date-desc') {
    return (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || byFile(a, b);
  }
  if (kind === 'date-asc') {
    return (a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')) || byFile(a, b);
  }
  if (kind === 'filename') return byFile;
  if (kind === 'order') return (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || bySlug(a, b);
  return (a, b) => String(a.title ?? '').localeCompare(String(b.title ?? '')) || bySlug(a, b);
}

/** Roots in `order`, each immediately followed by its children in `order`. */
function menuOrder(pages) {
  const byParent = new Map();
  for (const page of pages) {
    const key = page.parent_id ?? 0;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(page);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.title.localeCompare(b.title));
  }

  const out = [];
  const walk = (parent, depth) => {
    for (const page of byParent.get(parent) ?? []) {
      out.push({ page, depth });
      walk(page.id, depth + 1);
    }
  };
  walk(0, 0);
  return out;
}

/**
 * A page's URL. Nested pages carry their ancestors, so /concerto-offerings/john-adams/
 * — which is the URL contract the old site published and the sitemap enforces.
 *
 * @param {{ slug: string, parent?: any }} page
 */
export function urlFor(page) {
  if (!page) return '/';
  if (page.slug === 'home') return '/';

  const parts = [];
  const seen = new Set();
  for (let at = page; at && !seen.has(at.slug); at = at.parent) {
    seen.add(at.slug);
    parts.unshift(at.slug);
  }
  return `/${parts.join('/')}/`;
}
