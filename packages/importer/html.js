// Tier 2: does the new site say what the old site said?
//
// Not a byte comparison. The old build emitted markup from 2,320 lines of string
// concatenation and the new one emits it from templates; the whitespace, the
// attribute order and the icon markup all differ by construction, and none of
// that is worth knowing about. What is worth knowing is whether a page lost its
// quotes, or a link, or an image.
//
// So this compares three things per URL, each a set:
//
//   words   the visible text, as a bag of words
//   links   every href, as it would be followed
//   images  every R2 key referenced, whatever size it was asked for
//
// A missing word is content that did not survive. A missing link is a route out
// of the site that disappeared. Those are the failures a migration has.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

/** Every `<dir>/**\/index.html`, keyed by the URL it serves. */
/**
 * A page without the words v6 adds for a screen reader or a keyboard alone:
 * the title a vague link such as "More" or "HERE" carries in a `link-context`
 * span, and the skip link, which is out of sight until a keyboard reaches it.
 * Neither is part of what the page shows.
 */
const unannotated = (html) => html
  .replace(/<span class="visually-hidden link-context">[^<]*<\/span>/g, '')
  .replace(/<a class="skip-link"[^>]*>[^<]*<\/a>/g, '');

function pages(root) {
  const out = new Map();

  const walk = (dir, url) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full, `${url}${name}/`);
      else if (name === 'index.html') out.set(url, withoutPastLinks(unannotated(readFileSync(full, 'utf8'))));
    }
  };

  walk(root, '/');
  return out;
}

/**
 * A concert's More information and Ticket information buttons, taken off every
 * event that is not upcoming. The site stopped showing them once a concert has
 * happened, because the pages they point at are taken down — v5 still has them
 * on every past event. The new side has none to take off; stripping both sides
 * keeps this one rule rather than a copy per tier.
 */
function withoutPastLinks(html) {
  return html.replace(/<article\b[^>]*class="h-event[^"]*"[^>]*>[\s\S]*?<\/article>/g, (event) =>
    /class="upcoming-tag"/.test(event) ? event : event.replace(/<a\b[^>]*class="extra-link[^"]*"[^>]*>[\s\S]*?<\/a>/g, ''));
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"',
};

function text(html) {
  return html
    // Chrome, not content: the menu and the footer repeat on every page, and the
    // two builds order them differently enough to drown everything else.
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([a-z#0-9]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? ' ')
    // The new site curls apostrophes and the old one does not — deliberately, and
    // on every possessive on the site. Folding them here keeps the measurement
    // about content: otherwise `mcallister's` reads as a word that went missing.
    .replace(/[’‘]/g, "'")
    .toLowerCase();
}

/** Words worth comparing: four letters or more, so punctuation and articles stay out. */
const words = (html) => new Set(text(html).split(/[^a-z0-9’']+/).filter((w) => w.length >= 4));

const links = (html) => new Set(
  [...html.matchAll(/<a\b[^>]*\shref="([^"#]+)/gi)]
    // `&amp;` in an href is the correct spelling and the old build wrote a bare
    // `&`; comparing the raw attribute text made every query string differ.
    .map(([, href]) => href.replace(/&amp;/g, '&').replace(/\/$/, ''))
    .filter((href) => href && !href.startsWith('mailto:'))
    // Only things that are actually links. The old build put a non-URL
    // `ticket_url` — "$8 adults, $6 students and seniors", a phone number
    // wrapped in a <p> — straight into `href` unescaped, so 107 of its 479
    // anchors pointed at prose. Those are rendered as text now, and counting
    // them as lost routes would keep this permanently red for a fix.
    .filter((href) => /^(https?:\/\/|\/|\?|#)/.test(href))
    // Absolute media URLs depend on R2_PUBLIC_URL, which the two builds are given
    // differently here. The image comparison already normalises those keys.
    .map((href) => href.replace(/^https?:\/\/[^/]+\/(?=(downloads|biographies|recordings|live-excerpts)\/)/, '/assets/')),
);

/**
 * The R2 key inside an image URL, whatever resizing was asked for. `/cdn-cgi/image/
 * width=800,…/hero-images/x.jpg` and `/assets/hero-images/x.jpg` are the same
 * picture, and a migration that changed only the width should not read as a loss.
 */
const images = (html) => new Set(
  [...html.matchAll(/(?:src|href|url\()=?['"(]?[^'")\s]*?\/((?:hero|recording|composer-performer|user)-images|downloads|biographies|icons|recordings|live-excerpts)\/([^'")\s]+)/gi)]
    // Percent-decoded, because one build encodes the commas in a filename and the
    // other did not. Same picture either way.
    .map(([, folder, file]) => decodeURIComponent(`${folder}/${file}`.replace(/[),].*$/, ''))),
);

const missing = (before, after) => [...before].filter((item) => !after.has(item));

/**
 * @param {string} oldRoot  the old build's public/
 * @param {string} newRoot  dist/static
 */
export function compareSites(oldRoot, newRoot) {
  const before = pages(oldRoot);
  const after = pages(newRoot);

  const problems = [];
  for (const url of before.keys()) if (!after.has(url)) problems.push(`missing page: ${url}`);
  for (const url of after.keys()) if (!before.has(url)) problems.push(`unexpected page: ${url}`);

  const report = [];
  for (const [url, html] of before) {
    if (!after.has(url)) continue;
    const now = after.get(url);

    const lostWords = missing(words(html), words(now));
    const lostLinks = missing(links(html), links(now));
    const lostImages = missing(images(html), images(now));
    const total = words(html).size;

    report.push({
      url,
      kept: total ? Math.round(((total - lostWords.length) / total) * 100) : 100,
      words: lostWords.length,
      links: lostLinks.length,
      images: lostImages.length,
      sample: lostWords.slice(0, 6),
    });
  }

  report.sort((a, b) => a.kept - b.kept);
  return { problems, report };
}

/**
 * Tier 2b: the same things in the same order.
 *
 * `compareSites` reads each page as a bag, so a list that came out reversed
 * reads as complete — every word is there. That is how `/performances/` shipped
 * newest first when v5 listed them oldest first, and how the social icons lost
 * their order on every page. This compares three sequences per page — the links,
 * the `<time>` values and the headings — keeping only what both pages have, so a
 * word added or dropped is tier 2's business and a reordering is this one's.
 *
 * @returns {string[]} one line per sequence that differs
 */
export function compareOrder(oldRoot, newRoot) {
  const before = pages(oldRoot);
  const after = pages(newRoot);
  const problems = [];

  const clean = (s) => s.replace(/<[^>]+>/g, '').replace(/&([a-z#0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? ' ')
    .replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const sequences = (html) => {
    const body = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
    return {
      links: [...body.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1].replace(/[?#].*$/, '').replace(/\/$/, '')),
      times: [...body.matchAll(/<time\b[^>]*\bdatetime="([^"]+)"/g)].map((m) => m[1].slice(0, 10)),
      headings: [...body.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/g)].map((m) => clean(m[1])),
    };
  };
  // Each item's first appearance, among the items both sides have.
  const common = (a, b) => {
    const other = new Set(b);
    return [...new Set(a.filter((x) => other.has(x)))];
  };

  for (const [url, html] of before) {
    if (!after.has(url)) continue;
    const a = sequences(html);
    const b = sequences(after.get(url));
    for (const kind of ['links', 'times', 'headings']) {
      const x = common(a[kind], b[kind]);
      const y = common(b[kind], a[kind]);
      const at = x.findIndex((item, i) => item !== y[i]);
      if (at >= 0) problems.push(`${url} ${kind} differ from #${at}: v5 ${x.slice(at, at + 2).join(' | ')} — now ${y.slice(at, at + 2).join(' | ')}`);
    }
  }
  return problems;
}

/**
 * Pages whose text is meant to differ from v5's, and why. Anything not listed
 * here that differs is a failure.
 */
export const EXPECTED_TEXT_DIFFERENCES = {
  // Asked for: v5 rendered the composer bios block on Project Encore only, so
  // the bio written for Hailstork never appeared on his concerto page.
  '/concerto-offerings/adolphus-hailstork/': 'the composer bio v5 never showed',
  // 73 events carry prose in `ticket_url`. v5 made each a "Ticket information"
  // button linking to that prose as a relative URL — a 404 — and this shows the
  // prose instead. The other 116 buttons are unchanged.
  '/performances/': 'ticket details shown as text where v5 linked them to a 404',
};

/**
 * Tier 2c: the same text, word for word, in order.
 *
 * Tier 2 compares each page as a bag of words of four letters or more, so it
 * could not see a date that gained an ordinal (`May 14th`), a `--` that stopped
 * becoming an en dash, curled apostrophes on thirteen pages, a hero quote that
 * kept "Full review", or a month printed without its citation. This compares
 * the visible text as a sequence of words and marks — short words, numbers and
 * punctuation included.
 *
 * @returns {string[]} one line per page whose text differs unexpectedly
 */
export function compareText(oldRoot, newRoot, expected = EXPECTED_TEXT_DIFFERENCES) {
  const before = pages(oldRoot);
  const after = pages(newRoot);
  const problems = [];

  const tokens = (html) => html
    .replace(/<(script|style|template|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (m, n) => decodeEntity(n) ?? m)
    .match(/[\p{L}\p{N}’‘'“”"]+|[^\p{L}\p{N}\s]/gu) ?? [];

  for (const [url, html] of before) {
    if (!after.has(url)) {
      problems.push(`${url} is missing`);
      continue;
    }
    if (expected[url]) continue;
    const a = tokens(html);
    const b = tokens(after.get(url));
    const at = a.findIndex((t, i) => t !== b[i]);
    if (at >= 0 || a.length !== b.length) {
      const i = at >= 0 ? at : Math.min(a.length, b.length);
      problems.push(`${url} differs at word ${i}: v5 «${a.slice(Math.max(0, i - 4), i + 6).join(' ')}» — now «${b.slice(Math.max(0, i - 4), i + 6).join(' ')}»`);
    }
  }
  return problems;
}

/**
 * An entity's character, as a browser reads it: numeric, or any name HTML
 * defines. Tier 2's table folds curly quotes into straight ones on purpose;
 * tier 2c must not, since a curled apostrophe is exactly what it looks for.
 */
function decodeEntity(name) {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isFinite(code) ? String.fromCodePoint(code) : null;
  }
  return NAMED[name] ?? null;
}

const NAMED = {
  "aacute": "á",
  "amp": "&",
  "apos": "'",
  "auml": "ä",
  "bull": "•",
  "ccedil": "ç",
  "copy": "©",
  "eacute": "é",
  "egrave": "è",
  "gt": ">",
  "hellip": "…",
  "ldquo": "“",
  "lsquo": "‘",
  "lt": "<",
  "mdash": "—",
  "middot": "·",
  "nbsp": " ",
  "ndash": "–",
  "ntilde": "ñ",
  "oacute": "ó",
  "ouml": "ö",
  "quot": "\"",
  "rdquo": "”",
  "reg": "®",
  "rsquo": "’",
  "szlig": "ß",
  "trade": "™",
  "uuml": "ü"
};
