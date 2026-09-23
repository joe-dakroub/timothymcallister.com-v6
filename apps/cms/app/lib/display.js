// An entry's stored rows, as something to look at.
//
// Driven by the registry, so a field added to `schema.js` shows up here without
// anything else being written — the same property that makes one save path work
// for thirteen collections.

import { BLOCK_TYPES, collectionOf } from '@tmc/content/schema';
import { fieldLabel } from './labels.js';

/**
 * @param {string} collection
 * @param {{ entry: any, detail: any, heroQuotes: number[], blocks: any[] }} rows
 * @param {Map<number, { collection: string, slug: string, title: string }>} labels
 */
export function describe(collection, rows, labels) {
  const c = collectionOf(collection);
  const ref = (id) => labels.get(id) ?? { title: `#${id}`, slug: '', collection: '' };

  const fields = [];

  for (const [path, field] of Object.entries(c.fields)) {
    // Shown by the header as a pill, not as a row saying "Published: true".
    if (field.kind === 'published') continue;

    if (field.child === 'blocks') continue;

    if (field.child === 'page_hero_quotes') {
      if (rows.heroQuotes.length) {
        fields.push({ label: fieldLabel(path), refs: rows.heroQuotes.map(ref), text: null });
      }
      continue;
    }

    const [table, column] = field.col.split('.');
    const value = table === 'entries' ? rows.entry[column] : rows.detail?.[column];
    if (value == null || value === '') continue;

    fields.push(field.ref
      ? { label: fieldLabel(path), refs: [ref(value)], text: null }
      : { label: fieldLabel(path), refs: null, text: String(value) });
  }

  const blocks = (rows.blocks ?? []).map((block) => {
    const type = BLOCK_TYPES[block.type] ?? { payload: [] };
    return {
      type: block.type,
      label: fieldLabel(block.type),
      enabled: block.enabled === 1,
      scalar: type.payload.filter((k) => type.cols?.[k]).map((k) => block[type.cols[k]]).filter(Boolean),
      refs: (block.refs ?? []).map((r) => ref(r.entry_id)),
      files: (block.files ?? []).map((f) => f.title ?? f.file),
      photos: (block.photos ?? []).map((p) => p.asset),
    };
  });

  return { fields, blocks };
}

/** Every id an entry's rows point at, so their titles can be fetched in one go. */
export function referencedIds(collection, rows) {
  const c = collectionOf(collection);
  const ids = [...rows.heroQuotes];

  for (const field of Object.values(c.fields)) {
    if (!field.ref || !field.col) continue;
    const [table, column] = field.col.split('.');
    const value = table === 'entries' ? rows.entry[column] : rows.detail?.[column];
    if (value != null) ids.push(value);
  }

  for (const block of rows.blocks ?? []) {
    for (const r of block.refs ?? []) ids.push(r.entry_id);
  }

  return ids;
}
