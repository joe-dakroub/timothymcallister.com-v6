// Laying quotes out in columns.
//
// The browser's own multi-column balancing does badly with `break-inside: avoid`
// on items of very different heights: it fills the first column and leaves the
// last nearly empty. So the page computes the breaks itself and tags the items
// where a column should end. Character count stands in for rendered height, which
// is crude and is close enough for prose of one or two sentences.
//
// This is the one part of the old build that was an algorithm rather than markup,
// and it is the reason it lives in a module instead of a template.

import { prose, smartypants } from './site.js';

/** A quote, ready to render. `stripLinks` is for the hero, where there is no room. */
export function figure(quote, { stripLinks = false } = {}) {
  let body = prose(quote.body)
    .replace(/<br\s*\/?>\s*/gi, ' ')
    .replace(/\.{3}/g, '…')
    .trim();

  if (stripLinks) {
    body = body.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, '').replace(/\s+/g, ' ').trim();
  }

  return { body, author: quote.title, source: smartypants(quote.source ?? '') };
}

/**
 * A pull quote. The oversized mark above the body is the opening quotation glyph,
 * so a literal one at the start of the text renders a second opener directly
 * under it and reads as a typo.
 */
export function pullQuote(quote) {
  const body = prose(quote.body)
    .replace(/<br\s*\/?>\s*/gi, ' ')
    .replace(/\.{3}/g, '…')
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(<p[^>]*>)\s*[“"]/, '$1')
    .replace(/[”"]\s*(<\/p>)\s*$/, '$1');

  return { body, author: quote.title, source: quote.source ? smartypants(quote.source) : '' };
}

/**
 * A grid chunk, reordered for balance and tagged where the columns break.
 *
 * @param {any[]} chunk
 * @param {number} primaryCols  the widest layout this page uses
 */
export function grid(chunk, primaryCols = 2) {
  const reordered = lpt(chunk, primaryCols);
  const lengths = reordered.map((q) => String(q.body ?? '').length);

  const md = new Set(breakIndices(lengths, 2));
  const xl = new Set(breakIndices(lengths, 3));

  return reordered.map((quote, i) => ({
    ...figure(quote),
    slug: quote.slug,
    classes: [i && md.has(i) ? 'col-break-md' : '', i && xl.has(i) ? 'col-break-xl' : '']
      .filter(Boolean)
      .join(' '),
  }));
}

/**
 * Longest-processing-time scheduling: take the items longest-first and drop each
 * into whichever column is currently shortest. Near-optimal for balancing sums,
 * whatever the distribution. Each column is then restored to source order, so a
 * reader going down a column still moves forward in time.
 */
function lpt(items, cols) {
  if (items.length <= cols || cols < 2) return [...items];

  const slots = items
    .map((quote, index) => ({ quote, index, length: String(quote.body ?? '').length }))
    .sort((a, b) => b.length - a.length);

  const buckets = Array.from({ length: cols }, () => []);
  const sums = new Array(cols).fill(0);

  for (const slot of slots) {
    let shortest = 0;
    for (let c = 1; c < cols; c++) if (sums[c] < sums[shortest]) shortest = c;
    buckets[shortest].push(slot);
    sums[shortest] += slot.length;
  }

  for (const bucket of buckets) bucket.sort((a, b) => a.index - b.index);
  return buckets.flatMap((bucket) => bucket.map((slot) => slot.quote));
}

/** Where to break `lengths` into `parts` of roughly equal total, greedily. */
function breakIndices(lengths, parts) {
  if (parts < 2 || lengths.length < parts) return [];

  const breaks = [];
  let start = 0;

  for (let part = 1; part < parts; part++) {
    const remaining = lengths.slice(start).reduce((sum, n) => sum + n, 0);
    const target = remaining / (parts - part + 1);
    const last = lengths.length - (parts - part);

    let running = 0;
    let best = start + 1;
    let closest = Infinity;

    for (let i = start + 1; i <= last; i++) {
      running += lengths[i - 1];
      const distance = Math.abs(running - target);
      if (distance < closest) {
        closest = distance;
        best = i;
      }
    }

    breaks.push(best);
    start = best;
  }

  return breaks;
}

/** How many pull quotes a page of `total` quotes should break out. */
export const pullCount = (total) => (total < 5 ? 0 : Math.min(6, Math.ceil((total + 35) / 36)));

/** Split into `n` runs as evenly as the count allows. */
export function chunkEvenly(items, n) {
  const out = [];
  const base = Math.floor(items.length / n);
  const extra = items.length % n;

  let at = 0;
  for (let k = 0; k < n; k++) {
    const size = base + (k < extra ? 1 : 0);
    out.push(items.slice(at, at + size));
    at += size;
  }
  return out;
}

/**
 * A quotes block: the marked pull quotes become breakers, and the rest fill the
 * grid between them. With nothing marked it is a plain grid.
 *
 * @param {{ entry: any, pull: boolean }[]} refs
 */
export function blockLayout(refs, cols = 2) {
  const byDate = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''));

  const featured = refs.filter((r) => r.pull).map((r) => r.entry).sort(byDate);
  const rest = refs.filter((r) => !r.pull).map((r) => r.entry).sort(byDate);

  if (featured.length === 0) return [{ pull: null, grid: grid(rest, cols) }];

  const chunks = chunkEvenly(rest, Math.max(1, featured.length - 1));
  return featured.map((quote, i) => ({
    pull: pullQuote(quote),
    grid: (chunks[i] ?? []).length ? grid(chunks[i], cols) : [],
  }));
}
