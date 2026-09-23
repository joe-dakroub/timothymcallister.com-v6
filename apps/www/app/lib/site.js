// The site's own vocabulary: how a date reads, how an image URL is built, what a
// piece of prose looks like after the typographic passes.
//
// Everything here is a pure function of its arguments. The markup lives in the
// routes; this is what the routes call, and it is the part of `build.ts` that was
// never really HTML.

import { render as renderMarkdown } from '@tmc/content/markdown';
import { envVar } from './db.js';

// ---------------------------------------------------------------- dates

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** 1st, 2nd, 3rd, 4th — and 11th through 13th, which are the ones people get wrong. */
export function ordinal(n) {
  if (n % 100 >= 11 && n % 100 <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** `2027-05-15 19:30` -> `May 15th, 2027`. */
export function longDate(value) {
  const [y, m, d] = String(value ?? '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${MONTHS[m - 1]} ${ordinal(d)}, ${y}`;
}

/** `2027-05-15 19:30` -> `7:30 PM`, or empty when the date carries no time. */
export function timeOfDay(value) {
  const match = /\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/.exec(String(value ?? ''));
  if (!match) return '';

  const hour = Number(match[1]);
  const suffix = hour < 12 ? 'AM' : 'PM';
  return `${((hour + 11) % 12) + 1}:${match[2]} ${suffix}`;
}

/** The date portion alone, for `<time datetime>` and for sorting. */
export const isoDate = (value) => String(value ?? '').slice(0, 10);

// ---------------------------------------------------------------- media

const trimSlashes = (s) => String(s ?? '').replace(/\/+$/, '');

/**
 * The public URL of an R2 key.
 *
 * The key is encoded segment by segment: several filenames carry commas and
 * parentheses — `photo-may-25-2026,-2-32-21-pm.jpg` — and a comma is what
 * `/cdn-cgi/image` uses to separate its options. Encoding leaves no doubt about
 * where the options stop and the path starts.
 */
export function asset(key) {
  if (!key) return '';
  if (/^https?:\/\//.test(key)) return key;
  return `${trimSlashes(envVar('R2_PUBLIC_URL') ?? '/assets')}/${encodeKey(key)}`;
}

const encodeKey = (key) => String(key).split('/').map(encodeURIComponent).join('/');

/** '65% 35%' -> '0.65x0.35', which is what `/cdn-cgi/image` calls gravity. */
export function focalToGravity(focal) {
  const match = /^(\d+)%\s+(\d+)%$/.exec(String(focal ?? '').trim());
  return match ? `${Number(match[1]) / 100}x${Number(match[2]) / 100}` : '';
}

/**
 * A resized image. SVGs are served whole — resizing a vector costs a request and
 * buys nothing.
 *
 * @param {string} key
 * @param {{ width?: number, height?: number, fit?: string, quality?: number, focal?: string }} [opts]
 */
export function image(key, opts = {}) {
  if (!key) return '';

  const base = envVar('IMAGE_RESIZE_BASE');
  if (!base || key.endsWith('.svg') || /^https?:\/\//.test(key)) return asset(key);

  const options = ['format=auto', `quality=${opts.quality ?? 80}`, `fit=${opts.fit ?? 'cover'}`];
  if (opts.width) options.push(`width=${opts.width}`);
  if (opts.height) options.push(`height=${opts.height}`);

  const gravity = focalToGravity(opts.focal);
  if (gravity) options.push(`gravity=${gravity}`);

  return `${trimSlashes(base)}/${options.join(',')}/${encodeKey(key)}`;
}

/** `srcset` for a set of widths, so the browser picks. */
export function srcset(key, widths, opts = {}) {
  if (!key || key.endsWith('.svg')) return '';
  return widths.map((width) => `${image(key, { ...opts, width })} ${width}w`).join(', ');
}

// ------------------------------------------------------------ typography

/**
 * Straight quotes and dashes into the marks a typesetter would use.
 *
 * Used on plain text — a quote's citation, a publication name — and, through
 * `prose`, on rendered markup. See `prose` for why the order matters.
 */
export function smartypants(text) {
  // Text only, never markup. Several fields carry raw HTML — a `ticket_url`
  // reading `Contact <a href="http://example.org">…</a> for details` — and
  // curling the quotes around that `href` produced `href=”http://…”`, an anchor
  // the browser will not follow. Splitting on tags with a capture group leaves
  // them at the odd indices, untouched.
  return String(text ?? '')
    .split(/(<[^>]*>)/)
    .map((part, i) => (i % 2 === 1 ? part : marks(part)))
    .join('');
}

const marks = (text) => text
  .replace(/---/g, '—')
  .replace(/(^|[-—\s(["])'/g, '$1‘')
  .replace(/'/g, '’')
  .replace(/(^|[-—/[(‘\s])"/g, '$1“')
  .replace(/"/g, '”')
  .replace(/\.\.\./g, '…');

/**
 * The typographic pass, then markdown — in that order, deliberately.
 *
 * The old build ran them the other way round, and that quietly defeated the
 * pass: `marked` escapes an apostrophe to `&#39;`, so by the time smartypants
 * saw the rendered markup there was nothing left to curl. The published site has
 * straight apostrophes throughout for no better reason than that.
 *
 * Running it on the source is what the pass is for, and it is the one place this
 * port deliberately changes what a page says rather than how it is built.
 */
export function prose(source) {
  return renderMarkdown(smartypants(source));
}

/**
 * Markdown for somewhere that cannot hold a paragraph — a heading, a table cell.
 * The old build called this an inline render; here it is the block render with
 * its wrapper removed, so there is one markdown implementation and not two.
 */
export function inlineProse(source) {
  return prose(source).replace(/^<p>|<\/p>\s*$/g, '').trim();
}

/** Plain text, for a meta description or a search excerpt. */
export function plain(source, length = 200) {
  const text = String(source ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}

/**
 * Marks every external link so the stylesheet can badge it and the browser can
 * be told not to hand over the referrer.
 */
export function externalize(html, host = 'timothymcallister.com') {
  return String(html ?? '').replace(
    /<a\s+href="(https?:\/\/[^"]+)"/g,
    (match, href) => (href.includes(host)
      ? match
      : `<a class="external" target="_blank" rel="noopener noreferrer" href="${href}"`),
  );
}
