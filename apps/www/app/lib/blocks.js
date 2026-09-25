// `optional_content`, shaped for rendering.
//
// The old build had one function with a `context` switch, because the same block
// type renders differently on a concerto page and on Project Encore — and because
// several types render on one context only. That switch is here; the markup that
// used to sit beside it is in the routes.

import { asset, image, inlineProse, prose, smartypants, srcset } from './site.js';
import { blockLayout } from './quotes.js';
import { card } from './recordings.js';
import { STILLS, stillPath, upstream } from './stills.js';

/** Blocks of one type, already filtered to the enabled ones by the snapshot. */
export const of = (page, type) => (page.blocks ?? []).filter((b) => b.type === type);

/**
 * Consecutive video blocks merged into one.
 *
 * A concerto page with several clips should read as a compact 2-up gallery rather
 * than a tall stack, and the editor expresses that by adding several video blocks
 * in a row. Project Encore keeps each in its own tinted section, so it does not
 * call this.
 */
export function coalesceVideos(blocks) {
  const out = [];
  for (const block of blocks) {
    const previous = out.at(-1);
    if (block.type === 'video' && previous?.type === 'video') previous.srcs.push(block.src);
    else if (block.type === 'video') out.push({ ...block, srcs: [block.src] });
    else out.push(block);
  }
  return out;
}

/**
 * A YouTube embed as a facade: a thumbnail and a play button, with the real
 * iframe swapped in on click by `app/client/video-facade.js` — pointed at the
 * no-cookie domain, so nothing is set unless the visitor presses play. It saves
 * about 25 requests per video on first load.
 */
export function video(src) {
  const id = /\/embed\/([A-Za-z0-9_-]{6,})/.exec(String(src ?? ''))?.[1] ?? '';
  return {
    id,
    src,
    // Only when the URL is not a YouTube embed, which none currently are.
    fallback: id ? '' : src,
    // Replaced by `withStills` with the stills YouTube actually has. This one
    // exists for every video.
    thumbnail: id ? stillPath(id, 'hqdefault', 'jpg') : '',
    srcset: /** @type {string|null} */ (null),
    // Set by `withStills` from YouTube's own title, so each button and each
    // player is named for its video rather than all being "Video highlight".
    title: 'Video highlight',
  };
}

// YouTube's stills of a video, largest first, as WebP (`STILLS` in
// `stills.js`). The 4:3 ones carry black bars top and bottom, which the
// facade's 16:9 `object-fit: cover` crops away exactly, so each is as wide as
// it says. Each is served from the site: see `stills.js`.

/** One probe per video per build, however many pages show it. */
const probes = new Map();

/**
 * Which of a video's stills exist, asked of YouTube at build time.
 *
 * The facade used to ask for `maxresdefault.jpg` on every video, and five of
 * the site's clips have none: each was a 404 in the console of a concerto page
 * and a 1280px download on a phone where it did exist. A still that does not
 * answer in five seconds counts as missing, and a video with none left keeps
 * the JPEG every video has — so a build with no network still builds.
 *
 * @param {string} id
 * @returns {Promise<Array<[string, number]>>} the URL and width of each still found
 */
function stills(id) {
  if (!probes.has(id)) {
    probes.set(id, Promise.all(STILLS.map(async ([name, width]) => {
      try {
        const response = await fetch(/** @type {string} */ (upstream(id, `${name}.webp`)), { method: 'HEAD', signal: AbortSignal.timeout(5000) });
        return response.ok ? /** @type {[string, number]} */ ([stillPath(id, name, 'webp'), width]) : null;
      } catch {
        return null;
      }
    })).then((found) => found.filter((still) => still !== null)));
  }
  return probes.get(id);
}

/** One title lookup per video per build. */
const titles = new Map();

/**
 * A video's title, asked of YouTube's oEmbed endpoint at build time, or null
 * when it does not answer in five seconds — a build with no network still
 * builds, and names the clip by its place in the block instead.
 *
 * @param {string} id
 * @returns {Promise<string|null>}
 */
function titleOf(id) {
  if (!titles.has(id)) {
    const watch = `https://www.youtube.com/watch?v=${id}`;
    titles.set(id, fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { signal: AbortSignal.timeout(5000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => (typeof body?.title === 'string' ? body.title.replace(/\s+/g, ' ').trim() || null : null))
      .catch(() => null));
  }
  return titles.get(id);
}

/**
 * The same blocks, with every video's thumbnail set to the stills it has: a
 * `srcset` of all of them, and the middle one as `src`. Each video is named
 * too: its title, or "Video highlight 2 of 4" where YouTube did not say.
 *
 * @template {any[]} T
 * @param {T} blocks what `forPage` returned
 * @returns {Promise<T>}
 */
export async function withStills(blocks) {
  const groups = blocks.map((block) => block?.videos ?? []).filter((videos) => videos.length);
  await Promise.all(groups.flatMap((videos) => videos.map(async (clip, i) => {
    const [found, title] = clip.id ? await Promise.all([stills(clip.id), titleOf(clip.id)]) : [[], null];
    clip.title = title ?? (videos.length > 1 ? `Video highlight ${i + 1} of ${videos.length}` : 'Video highlight');
    if (!found.length) return;
    clip.thumbnail = (found.find(([, width]) => width === 480) ?? found[0])[0];
    clip.srcset = found.map(([url, width]) => `${url} ${width}w`).join(', ');
  })));
  return blocks;
}

/** A file download row. A bare string is a path; an object carries a title. */
export function download(entry) {
  const path = typeof entry === 'string' ? entry : entry.file;
  const name = String(path ?? '').split('/').pop() ?? '';
  return {
    href: asset(path),
    label: (typeof entry === 'string' ? '' : entry.title) || name,
  };
}

/** A press photo, offered at web and print size. */
export function photo(key, assets) {
  const meta = assets.get(key) ?? {};
  return {
    alt: meta.alt ?? '',
    attribution: meta.attribution ?? '',
    preview: image(key, { width: 1200, height: 600, fit: 'cover', focal: meta.focal_point }),
    // Shown 342px wide on a phone and 600px at most: 1200px alone was twice
    // what any screen used, and Lighthouse counted it on every visit.
    previewSet: [600, 900, 1200]
      .map((width) => `${image(key, { width, height: width / 2, fit: 'cover', focal: meta.focal_point })} ${width}w`)
      .join(', '),
    web: image(key, { width: 2000, fit: 'scale-down' }),
    print: asset(key),
  };
}

/** A composer's biography, with a portrait when there is one. */
export function composerBio(composer, assets) {
  const meta = composer.image ? assets.get(composer.image) ?? {} : {};
  return {
    title: composer.title,
    body: prose(composer.body || composer.biography || ''),
    image: composer.image ? image(composer.image, { width: 512, height: 512, fit: 'cover' }) : '',
    // The portrait is drawn at 160px; 512px was for a screen that never asks.
    imageSet: composer.image
      ? [160, 320, 512].map((width) => `${image(composer.image, { width, height: width, fit: 'cover' })} ${width}w`).join(', ')
      : '',
    alt: meta.alt || composer.title,
    attribution: meta.attribution ?? '',
  };
}

/** An interview or feature, with its citation. */
export function externalLink(link) {
  // One string, built here. Rendering the publication and the date as two
  // adjacent interpolations ran them together — `Philadelphia Inquirer` and
  // `September 2023` became `Inquirerseptember`, which cost both words.
  //
  // The source may carry inline markup (`<i>Publication</i>`), so it goes through
  // the typographic pass; the date is plain text and is escaped, because the
  // whole thing is rendered with `html()`.
  const source = link.source ? smartypants(link.source) : '';
  const when = link.month_year ? escapeText(link.month_year) : '';

  return {
    title: link.title,
    url: link.link_url,
    // v5 wrote a citation only for a link with a source, and the month only
    // after one: a month on its own is not shown.
    citation: source ? (when ? `${source}, ${when}` : source) : '',
  };
}

const escapeText = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Every block a page has, in order, shaped for one context. A type that does not
 * belong in this context is dropped — which is what the old switch's early
 * `return ""` did.
 *
 * @param {any} page
 * @param {{ context: 'biography'|'concerto'|'encore'|'photos', assets: Map<string, any> }} opts
 */
export function forPage(page, { context, assets }) {
  const allowed = ALLOWED[context] ?? new Set();
  const blocks = context === 'concerto' ? coalesceVideos(page.blocks ?? []) : page.blocks ?? [];

  let videos = 0;

  return blocks
    .filter((block) => allowed.has(block.type))
    .map((block) => shape(block, { context, assets, first: block.type === 'video' && videos++ === 0 }))
    .filter(Boolean);
}

const ALLOWED = {
  biography: new Set(['file_downloads']),
  photos: new Set(['file_downloads', 'photo_downloads']),
  // Composer bios are here as well as on Project Encore. v5 rendered them on
  // Project Encore only, and dropped the block everywhere else — so twelve
  // concerto pages carried a bio of their composer that never appeared.
  concerto: new Set(['file_downloads', 'external_links', 'quotes', 'recordings', 'video', 'news', 'live_excerpts',
    'composer_performer_biographies']),
  encore: new Set(['composer_performer_biographies', 'content', 'external_links', 'quotes',
    'recordings', 'video', 'news', 'live_excerpts']),
};

function shape(block, { context, assets, first }) {
  const type = block.type;
  const entries = block.refs.map((ref) => ref.entry);

  if (type === 'file_downloads') {
    return entries.length || block.files.length
      ? { type, files: block.files.map((file) => download(file)) }
      : null;
  }
  if (type === 'photo_downloads') {
    // Numbered, so each photo's two download links have names of their own:
    // eighteen links shared two names between them.
    return { type, photos: block.photos.map((key, i) => ({ ...photo(key, assets), number: i + 1 })) };
  }
  if (type === 'composer_performer_biographies') {
    // A composer with no biography and no portrait is only a name, and a block
    // of names under "About the Composer" says nothing. Of the thirteen blocks
    // there are, two point at a composer with a bio — Adolphus Hailstork and Liz
    // Ames — and those are the two that show.
    const composers = entries.map((composer) => composerBio(composer, assets))
      .filter((composer) => composer.body || composer.image);
    return composers.length
      ? {
        type,
        // Read by the concerto page, where every block is headed; Project
        // Encore's list has no heading, as it had none in v5.
        heading: composers.length === 1 ? 'About the Composer' : 'About the Composers',
        composers,
      }
      : null;
  }
  if (type === 'content') {
    return block.content ? { type, groups: composerGroups(block.content) } : null;
  }
  if (type === 'external_links') {
    return entries.length ? { type, links: entries.map(externalLink) } : null;
  }
  if (type === 'quotes') {
    return block.refs.length
      ? { type, heading: context === 'concerto' ? 'The Critics Speak' : 'Applause', sections: blockLayout(block.refs) }
      : null;
  }
  if (type === 'recordings') {
    return entries.length
      ? {
        type,
        heading: entries.length === 1 ? 'Recording' : 'Recordings',
        recordings: entries.map((recording) => card(recording)),
      }
      : null;
  }
  if (type === 'video') {
    const sources = (block.srcs ?? [block.src]).filter(Boolean);
    return sources.length ? { type, first, grid: sources.length > 1, videos: sources.map(video) } : null;
  }
  if (type === 'news') {
    return entries.length
      ? { type, items: entries.map((item) => ({ ...item, summary: inlineProse(item.body ?? '') })) }
      : null;
  }
  if (type === 'live_excerpts') {
    if (!entries.length) return null;

    return {
      type,
      // `scale-down` with a width only: the photo beside the list keeps its own
      // proportions, and the stylesheet drops the side-by-side grid when there
      // is no photo at all.
      image: block.image ? image(block.image, { width: 1024, fit: 'scale-down' }) : '',
      imageSet: block.image ? srcset(block.image, [480, 768, 1024], { fit: 'scale-down' }) : '',
      count: entries.length,
      label: entries.length === 1 ? '1 excerpt' : `${entries.length} excerpts`,
      samples: entries.map((sample) => ({
        slug: sample.slug,
        title: sample.title,
        composer: sample.composer?.title ?? '',
        audio: asset(sample.audio_sample),
      })),
    };
  }

  return null;
}

/**
 * The Project Composers block, which is a plain-text list rather than markdown.
 *
 * The source is a volume heading ending in a colon, then a name and its URL on
 * consecutive lines, blank lines between composers:
 *
 *     Volume I:
 *     Nina Shekhar
 *     https://www.ninashekhar.com
 *
 * Rendering it as markdown gives a wall of paragraphs with the raw URL as the
 * link text. The old build parsed it, and the stylesheet is written for what
 * that parse produced: a `.composer-group` per volume holding a `<ul>` of names.
 *
 * @param {string} raw
 * @returns {{ heading: string, composers: { name: string, url: string }[] }[]}
 */
export function composerGroups(raw) {
  const lines = String(raw ?? '').split('\n').map((line) => line.trim()).filter(Boolean);

  /** @type {{ heading: string, composers: { name: string, url: string }[] }[]} */
  const groups = [];
  let current = { heading: '', composers: /** @type {{ name: string, url: string }[]} */ ([]) };
  let pending = '';

  const close = () => {
    if (current.heading || current.composers.length) groups.push(current);
  };

  for (const line of lines) {
    if (/:\s*$/.test(line)) {
      close();
      current = { heading: line.replace(/:\s*$/, ''), composers: [] };
      pending = '';
      continue;
    }

    if (/^https?:\/\//.test(line)) {
      // A URL belongs to the name above it, unless that name already has one —
      // then it is a second link and starts a nameless entry, which is what the
      // old parser did and what the content relies on.
      const last = current.composers[current.composers.length - 1];
      if (pending) current.composers.push({ name: pending, url: line });
      else if (last && !last.url) last.url = line;
      else current.composers.push({ name: '', url: line });
      pending = '';
      continue;
    }

    if (pending) current.composers.push({ name: pending, url: '' });
    pending = line;
  }

  if (pending) current.composers.push({ name: pending, url: '' });
  close();

  return groups.map((group) => ({
    heading: group.heading,
    composers: group.composers.map((composer) => ({
      name: smartypants(composer.name),
      url: composer.url,
    })),
  }));
}
