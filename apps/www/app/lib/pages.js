// Which pages exist, and what each one needs to render.
//
// The old build looped over the pages collection and dispatched on `template`
// through a switch. Here the route is a catch-all and `paths()` is that same
// loop — it tells the build every URL to write, and the build writes them.

import { loadSnapshot, urlFor } from '@tmc/content/snapshot';
import { db } from './db.js';

/**
 * Templates that have a route file of their own.
 *
 * The catch-all must not also claim their URLs. It did, and because a page is
 * written to `<url>/index.html` the two routes wrote the same file — the catch-all
 * won, and `/performances/` rendered with no performances on it and nothing said.
 * Adding a template's route means adding it here.
 */
const OWNED_TEMPLATES = new Set([
  'home', 'performances', 'applause', 'news', 'premieres', 'concerto-offering',
  'recordings', 'contact', 'biography', 'photos-info', 'project-encore',
]);

/**
 * `concerto-offerings` declares no template at all — it is the landing page for
 * the offerings, and the old build recognised it by slug. Two pages have no
 * template; the other is `prism-quartet`, which is an off-site nav entry.
 */
const OWNED_SLUGS = new Set(['concerto-offerings']);

export const owns = (page) => OWNED_TEMPLATES.has(page.template) || OWNED_SLUGS.has(page.slug);

/**
 * Every page URL, as `paths()` wants them: one object of route params per file
 * the build should write.
 *
 * A page carrying `link_url` is a navigation entry pointing off-site — it exists
 * for ordering and for the menu, and has no page of its own. `home` is `/`, which
 * the index route owns.
 */
export async function pagePaths() {
  const site = await loadSnapshot(await db());

  return [...site.pages.values()]
    .filter((page) => !page.link_url && page.slug !== 'home')
    .filter((page) => !owns(page))
    .map((page) => ({ path: urlFor(page).replace(/^\/|\/$/g, '') }));
}

/**
 * The page at a URL, or null. Looked up by the path it renders at rather than by
 * slug, so a nested page is only reachable at its real URL — `/john-adams/` is a
 * 404 when the page lives at `/concerto-offerings/john-adams/`.
 *
 * @param {string} path  the catch-all parameter, with no surrounding slashes
 */
export async function pageAt(path) {
  const site = await loadSnapshot(await db());

  // `home` renders at `/`, not at `/home/` — so comparing a normalised path
  // against `urlFor` misses it, and the home page silently lost its hero.
  const trimmed = path.replace(/^\/|\/$/g, '');
  const wanted = trimmed === '' || trimmed === 'home' ? '/' : `/${trimmed}/`;

  for (const page of site.pages.values()) {
    if (!page.link_url && urlFor(page) === wanted) return { site, page };
  }
  return { site, page: null };
}

/** The hero image and its focal point, or null when the page has none. */
export function heroOf(site, page) {
  if (!page.hero?.image) return null;

  const meta = site.assets.get(page.hero.image) ?? {};
  return {
    image: page.hero.image,
    focal: meta.focal_point ?? '',
    alt: meta.alt ?? '',
    attribution: meta.attribution ?? '',
    position: page.hero.position ?? meta.focal_point ?? '50% 50%',
    quotes: page.hero.quotes,
  };
}

/** The blocks of one type, in page order. */
export const blocksOf = (page, type) => (page.blocks ?? []).filter((b) => b.type === type);

/** The first block of a type, or null. */
export const blockOf = (page, type) => blocksOf(page, type)[0] ?? null;
