// Reading and writing the on-disk form of an entry.
//
// This is the file format the old repo stores and the importer reads, kept
// because the round-trip verifier writes it back out and diffs. Nothing in the
// running apps calls `emitFile` — but if it ever stops producing byte-identical
// output, the proof that the migration lost nothing stops being a proof.
//
// Key *order* is not this module's job. `rows.js` builds the object with its keys
// already in the order they should be written, at every level, and YAML.stringify
// follows insertion order. A reordering pass here would be a second opinion about
// the same thing.

import YAML from 'yaml';

/** @typedef {{ attrs: Record<string, unknown>, body: string }} ParsedFile */

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

/**
 * @param {string} raw
 * @param {'md' | 'yaml'} format
 * @returns {ParsedFile}
 */
export function parseFile(raw, format) {
  if (format === 'yaml') return { attrs: YAML.parse(raw) ?? {}, body: '' };

  // A .md file with no frontmatter is all body, not a parse error. One exists.
  const match = raw.match(FRONTMATTER);
  if (!match) return { attrs: {}, body: raw };

  return { attrs: YAML.parse(match[1]) ?? {}, body: match[2] ?? '' };
}

/**
 * `lineWidth: 0` never folds a long string onto two lines, and `blockQuote:
 * 'literal'` writes `|` rather than `>-`, so a blank line in the editor survives
 * as a paragraph break. Both match what the old CMS emitted.
 *
 * @param {Record<string, unknown>} attrs
 * @param {string} body
 * @param {'md' | 'yaml'} format
 * @returns {string}
 */
export function emitFile(attrs, body, format) {
  const yaml = YAML.stringify(attrs, { lineWidth: 0, blockQuote: 'literal' }).replace(/\n$/, '');
  return format === 'yaml' ? `${yaml}\n` : `---\n${yaml}\n---\n${body}`;
}

/**
 * Drop the extension, then the YYYY-MM-DD- sort prefix that dated collections
 * carry. Two entries differing only by date prefix share a slug, which is the
 * uniqueness rule `UNIQUE (collection, slug)` now enforces.
 *
 * The dot in `the-washington-post.1` is deliberately kept: those files are
 * distinct entries today, not duplicates to be cleaned up.
 *
 * @param {string} name
 * @returns {string}
 */
export function slugFromFilename(name) {
  return name.replace(/\.(md|yaml)$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

/** @param {string} name @returns {string} */
export function dateFromFilename(name) {
  return name.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? '';
}

/** @param {string} name @returns {'md' | 'yaml'} */
export function formatFromFilename(name) {
  return name.endsWith('.md') ? 'md' : 'yaml';
}

/**
 * The old CMS's slugify, unchanged — a different answer here would rename files
 * on the first save after the migration.
 *
 * @param {string} s
 * @returns {string}
 */
export function slugify(s) {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}
