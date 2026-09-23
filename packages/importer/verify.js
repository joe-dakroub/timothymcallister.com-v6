// Proof that the migration lost nothing, in three tiers.
//
//   1a  canonical vs export   the database round-trips, byte for byte
//   1b  original vs canonical the model dropped no field
//   3   invariants            the foreign keys hold and the counts match
//
// Tier 2, render equivalence against the old site's HTML, arrives with apps/www.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { formatFromFilename, parseFile } from '@tmc/content/emit';
import { COLLECTIONS } from '@tmc/content/schema';

// A per-collection count, so an import that silently drops rows is caught by
// something other than the eye. These track the content tree rather than freeze
// it: the tree is the source of truth until cutover and it still grows, so a
// number here moves when a file is added there — `news`, `performances` and
// `recordings` each gained one or more after the migration was first verified.
const EXPECTED = {
  pages: 29, news: 26, performances: 817, recordings: 54, quotes: 149, premieres: 163,
  'premiere-categories': 3, 'composers-performers': 152, producers: 23, links: 28,
  'live-excerpts': 20, contacts: 5, 'social-links': 5,
};

/** Every file under a content tree, as `collection/filename` -> raw text. */
function readAll(root) {
  const out = new Map();
  for (const [name, c] of Object.entries(COLLECTIONS)) {
    const dir = path.join(root, c.dir);
    if (!safeStat(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (/\.(md|yaml)$/.test(f)) out.set(`${name}/${f}`, readFileSync(path.join(dir, f), 'utf8'));
    }
  }
  return out;
}

const safeStat = (p) => { try { return statSync(p); } catch { return null; } };

/** Tier 1a. Byte-identical, not "identical modulo whitespace". */
export function diffTrees(aRoot, bRoot) {
  const a = readAll(aRoot);
  const b = readAll(bRoot);
  const problems = [];

  for (const key of a.keys()) if (!b.has(key)) problems.push(`missing from export: ${key}`);
  for (const key of b.keys()) if (!a.has(key)) problems.push(`unexpected in export: ${key}`);
  for (const [key, text] of a) if (b.has(key) && b.get(key) !== text) problems.push(`differs: ${key}`);

  return problems;
}

/**
 * Tier 1b. Compares the *parsed* original against the parsed canonical form, with
 * the normalisations the migration is allowed to make stripped from both: key
 * order, YAML quoting and folding, and explicitly-null or empty members.
 *
 * This is the half that cannot be fooled. Tier 1a compares two outputs of the
 * same mapping, so a field the model drops disappears from both sides and the
 * diff stays clean. Here the left-hand side never passes through the model.
 */
export function diffSemantics(originalRoot, canonicalRoot) {
  const originals = readAll(originalRoot);
  const canonical = readAll(canonicalRoot);
  const problems = [];

  for (const [key, raw] of originals) {
    if (!canonical.has(key)) continue;
    const format = formatFromFilename(key);
    const before = parseFile(raw, format);
    const after = parseFile(canonical.get(key), format);

    const lost = missing(normalize(before.attrs), normalize(after.attrs), '');
    for (const p of lost) problems.push(`${key}: lost ${p}`);
    if (before.body.trimEnd() !== after.body.trimEnd()) problems.push(`${key}: body differs`);
  }

  return problems;
}

// After normalising, a container whose every member was blank is itself blank —
// `hero_image: { image: null, quotes: [] }` says nothing that no hero_image does
// not. Without this the two pages carrying exactly that read as losses.
const blank = (v) =>
  v == null || v === ''
  || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize).filter((v) => !blank(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const v = normalize(value[key]);
      if (!blank(v)) out[key] = v;
    }
    return out;
  }
  // The one lossy-looking case that is not: 26 files quote their lat/lng and the
  // column is REAL, so "42.0972973" and 42.0972973 have to compare equal.
  if (typeof value === 'string' && /^-?\d+\.\d+$/.test(value)) return Number(value);
  return value;
}

/** Paths present on the left and absent or changed on the right. */
function missing(before, after, prefix) {
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [prefix];
    if (before.length !== after.length) return [`${prefix} (${before.length} -> ${after.length})`];
    return before.flatMap((v, i) => missing(v, after[i], `${prefix}[${i}]`));
  }
  if (before && typeof before === 'object') {
    if (!after || typeof after !== 'object') return [prefix];
    return Object.keys(before).flatMap((k) =>
      missing(before[k], after[k], prefix ? `${prefix}.${k}` : k));
  }
  return before === after ? [] : [`${prefix} (${JSON.stringify(before)} -> ${JSON.stringify(after)})`];
}

/** Tier 3. Cheap enough to keep in CI forever. */
export async function invariants(db) {
  const problems = [];
  const all = async (sql) => (await db.prepare(sql).all()).results;

  const fk = await all('PRAGMA foreign_key_check');
  if (fk.length) problems.push(`${fk.length} foreign key violations`);

  const counts = Object.fromEntries(
    (await all('SELECT collection, COUNT(*) n FROM entries GROUP BY collection')).map((r) => [r.collection, r.n]),
  );
  for (const [name, want] of Object.entries(EXPECTED)) {
    if (counts[name] !== want) problems.push(`${name}: ${counts[name] ?? 0} entries, expected ${want}`);
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const refs = (await all('SELECT COUNT(*) n FROM incoming'))[0].n;

  const orphans = await all(
    'SELECT COUNT(*) n FROM entries WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM entries)',
  );
  if (orphans[0].n) problems.push(`${orphans[0].n} orphaned parent_id`);

  const fts = (await all("SELECT COUNT(*) n FROM entries_fts WHERE entries_fts MATCH 'saxophone'"))[0].n;

  return { problems, total, refs, fts, counts };
}

export { EXPECTED };
