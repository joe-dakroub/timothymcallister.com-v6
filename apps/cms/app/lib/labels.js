// What a collection and a field are called in the interface, as opposed to what
// they are called in the database.

import { COLLECTION_NAMES } from '@tmc/content/schema';

/** @type {Record<string, string>} */
const NAMES = {
  pages: 'Pages',
  news: 'News',
  performances: 'Performances',
  recordings: 'Recordings',
  quotes: 'Quotes',
  premieres: 'Premieres',
  'premiere-categories': 'Premiere Categories',
  'composers-performers': 'Composers & Performers',
  producers: 'Producers',
  links: 'Links',
  'live-excerpts': 'Live Excerpts',
  contacts: 'Contacts',
  'social-links': 'Social Links',
};

/** @param {string} name */
export const collectionLabel = (name) => NAMES[name] ?? titleCase(name);

/**
 * Where a collection is browsed.
 *
 * Pages are a tree, not a table — the registry gives them no list columns, so
 * `/collections/pages` renders a table with nothing in it. One answer, so the
 * sidebar and the dashboard cannot disagree about where Pages is.
 *
 * @param {string} name
 */
export const collectionHref = (name) => (name === 'pages' ? '/pages' : `/collections/${name}`);

/**
 * The sidebar, A to Z.
 *
 * It used to be the registry's order, which is the order the importer walks the
 * content tree in and means nothing to somebody looking for Producers. Media is
 * in the sort rather than pinned to the end: the sidebar draws one flat list,
 * and a list that is alphabetical except for its last item is neither.
 */
export const NAV = [
  ...COLLECTION_NAMES.map((name) => ({
    name,
    label: collectionLabel(name),
    href: collectionHref(name),
  })),
  { name: 'media', label: 'Media', href: '/media' },
].sort((a, b) => a.label.localeCompare(b.label));

/** `hero_image.quotes` -> `Hero image quotes`. */
export function fieldLabel(path) {
  return titleCase(path.replace(/\./g, ' '));
}

function titleCase(s) {
  const words = s.replace(/[-_]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Which nav item a URL belongs to. Editing a page is still "Pages", and so is
 * the tree — otherwise the highlight disappears exactly when you are deepest in.
 *
 * @param {string} pathname
 */
export function currentNav(pathname) {
  if (pathname.startsWith('/pages')) return '/pages';
  if (pathname.startsWith('/media')) return '/media';
  // Through `collectionHref`, which the nav's links are built with: a page's
  // record is `/collections/pages/:id` and the Pages link is `/pages`, so
  // matching on the path alone left Pages unselected while a page was open.
  const match = pathname.match(/^\/collections\/([a-z-]+)/);
  return match ? collectionHref(match[1]) : pathname;
}
