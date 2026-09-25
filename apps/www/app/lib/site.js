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

/** `2027-05-15` -> `May 15, 2027` — v5's `formatPlainDate`, which every news date used. */
export function plainDate(value) {
  const [y, m, d] = String(value ?? '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(value ?? '');
  return `${MONTHS[m - 1]} ${d}, ${y}`;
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
/**
 * v5's typographic pass, ported exactly: `--` to an en dash, `---` to an em dash,
 * `...` to an ellipsis, and straight quotes curled. It reads HTML and changes
 * only the text between tags, skipping `<pre>`, `<code>`, `<script>` and
 * `<style>` whole, so an attribute value never reaches it.
 *
 * Applied to a raw field — a quote's source, a contact's name — it curls that
 * field's quotes, as v5 did.
 */
export function smartypants(html) {
  const source = String(html ?? '');
  const out = [];
  let i = 0;
  while (i < source.length) {
    const skip = source.slice(i).match(/^<(pre|code|script|style)\b[\s\S]*?<\/\1>/i);
    if (skip) {
      out.push(skip[0]);
      i += skip[0].length;
      continue;
    }
    if (source[i] === '<') {
      const end = source.indexOf('>', i);
      if (end >= 0) {
        out.push(source.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    const next = source.indexOf('<', i);
    const stop = next < 0 ? source.length : next;
    out.push(marks(source.slice(i, stop)));
    i = stop;
  }
  return out.join('');
}

const marks = (text) => text
  .replace(/---/g, '—')
  .replace(/--/g, '–')
  .replace(/\.{3}/g, '…')
  .replace(/(^|[-\s(\[—–])"(\S)/g, '$1“$2')
  .replace(/(\S)"/g, '$1”')
  .replace(/(^|[-\s(\[—–])'(\S)/g, '$1‘$2')
  .replace(/(\w)'(\w)/g, '$1’$2')
  .replace(/(\S)'/g, '$1’');

/**
 * Markdown, then the typographic pass — v5's order, kept for the sake of
 * publishing exactly what v5 did.
 *
 * In this order the pass curls no quotes in a body: `marked` has already
 * escaped every quote to an entity, and the pass sees `&#39;`, not `'`. So a
 * body keeps straight quotes and gets its dashes and ellipses, which is what the
 * published site has always shown. Running the pass on the source first would
 * curl them — this port did that for a while, and it made thirteen pages differ
 * from v5 by their apostrophes alone.
 */
export function prose(source) {
  return markFootnoteRefs(smartypants(renderMarkdown(source)));
}

/**
 * v5's footnote markers. The repertoire uses `*`, `^`, `+` and `#` as
 * references — leading a legend entry ("*Dedicated to Tim McAllister") and
 * trailing a list item ("Saxophone Concerto *") — and v5 wrapped each in
 * `<sup class="ref">`, which the stylesheet shrinks and raises so it reads as a
 * reference rather than as punctuation. Ported exactly: only text between
 * tags, never inside `pre`, `code`, `script` or `style`. Tier 2 could not see
 * it go, because a marker is not a word.
 *
 * @param {string} html
 */
export function markFootnoteRefs(html) {
  const out = [];
  let i = 0;
  while (i < html.length) {
    const skip = html.slice(i).match(/^<(pre|code|script|style)\b[\s\S]*?<\/\1>/i);
    if (skip) {
      out.push(skip[0]);
      i += skip[0].length;
      continue;
    }
    if (html[i] === '<') {
      const end = html.indexOf('>', i);
      if (end >= 0) {
        out.push(html.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    const next = html.indexOf('<', i);
    const stop = next < 0 ? html.length : next;
    out.push(markRefs(html.slice(i, stop)));
    i = stop;
  }
  return out.join('');
}

/**
 * A marker leading a word, or ending the text between two tags. Anchored to
 * the end of the segment, not to any space, so a `+` between two words stays.
 *
 * @param {string} text
 */
const markRefs = (text) => text.replace(
  /(^|\s)([*^+#])(?=[A-Za-z])|([*^+#])(?=$)/g,
  (_match, lead, leading, trailing) => (leading ? `${lead}<sup class="ref">${leading}</sup>` : `<sup class="ref">${trailing}</sup>`),
);

/**
 * The words a link may not stand on alone, as Lighthouse lists them: "here",
 * "more", "read more". Read out of context — a screen reader's list of links,
 * a search engine — each names nothing.
 */
const VAGUE = new Set([
  'click here', 'click this', 'go', 'here', 'information', 'learn more', 'more',
  'more info', 'more information', 'right here', 'read more', 'see more', 'start', 'this',
]);

/**
 * Gives every vague link in a body the name of what it belongs to, in text a
 * screen reader reads and the eye does not: "HERE" in a news item becomes
 * "HERE (Colorado Music Festival…)" to anyone listening. The words on screen
 * are the editor's, unchanged.
 *
 * @param {string} html rendered prose
 * @param {string} context the title of the entry the body belongs to
 */
export function describeLinks(html, context) {
  if (!context) return html;
  const note = `<span class="visually-hidden link-context"> (${escapeText(context)})</span>`;
  return String(html).replace(/(<a\b[^>]*>)([\s\S]*?)(<\/a>)/gi, (whole, open, inner, close) => {
    const words = inner.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    return VAGUE.has(words) ? open + inner + note + close : whole;
  });
}

const escapeText = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
    // A body may hold markup as well as markdown: a ticket note is often a
    // paragraph in tags. A tag is not text.
    .replace(/<[^>]+>/g, ' ')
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
