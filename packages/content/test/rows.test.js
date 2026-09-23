// The cases in the content that a whole-tree diff would report as one line, if
// it reported them at all. Each of these was a real shape in the old repo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fromRows, toRows } from '../rows.js';

/** Resolves a slug to an id and back, the way the importer's index does. */
const SLUGS = ['donald-sinta', 'john-adams', 'neuma-records', 'a-composer', 'a-category'];
const resolveRef = (_collection, slug) => {
  const i = SLUGS.indexOf(slug);
  if (i < 0) throw new Error(`unresolved ${slug}`);
  return i + 1;
};
const slugOf = (id) => SLUGS[id - 1];

/** toRows then fromRows, which is the round trip every entry makes. */
function roundTrip(collection, filename, format, attrs, body = '') {
  const rows = toRows(collection, { filename, format, attrs, body }, resolveRef);
  return fromRows(collection, rows, slugOf);
}

test('published is written only when false', () => {
  const shown = roundTrip('producers', 'a.yaml', 'yaml', { title: 'A' });
  assert.equal('published' in shown.attrs, false, 'a published entry gains no key');

  const hidden = roundTrip('producers', 'a.yaml', 'yaml', { title: 'A', published: false });
  assert.equal(hidden.attrs.published, false);
});

test('a pull quote keeps its object form; a plain one stays a bare slug', () => {
  const { attrs } = roundTrip('pages', 'p.yaml', 'yaml', {
    title: 'P',
    optional_content: [{
      id: 'abc123', type: 'quotes', enabled: true,
      quotes: ['donald-sinta', { slug: 'john-adams', pull: true }],
    }],
  });

  assert.deepEqual(attrs.optional_content[0].quotes, [
    'donald-sinta',
    { slug: 'john-adams', pull: true },
  ]);
});

test('a key the registry does not model survives in extra', () => {
  const { attrs } = roundTrip('performances', '2009-05-17-x.yaml', 'yaml', {
    title: 'X', date: '2009-05-17', Information: '215-438-5282',
  });

  assert.equal(attrs.Information, '215-438-5282');
});

test('a quoted latitude comes back as a number, not a string', () => {
  const { attrs } = roundTrip('performances', '2027-05-15-x.yaml', 'yaml', {
    title: 'X', latitude: '42.0972973', longitude: '-86.3897458', date: '2027-05-15 19:30',
  });

  assert.equal(attrs.latitude, 42.0972973);
  assert.equal(attrs.date, '2027-05-15 19:30', 'a date with a time is a string, not a Date');
});

test('keys come out in registry order, at every level', () => {
  const { attrs } = roundTrip('recordings', '2025-07-27-x.md', 'md', {
    // deliberately scrambled on the way in
    media: { album_audio_sample: 's.mp3', album_artwork: 'a.jpg' },
    date: '2025-07-27',
    producer: { url: 'https://example.com', producer: 'neuma-records', catalog_number: 'N235' },
    title: 'X',
  }, 'notes');

  assert.deepEqual(Object.keys(attrs), ['title', 'date', 'producer', 'media']);
  assert.deepEqual(Object.keys(attrs.producer), ['producer', 'catalog_number', 'url']);
  assert.deepEqual(Object.keys(attrs.media), ['album_artwork', 'album_audio_sample']);
});

test('a disabled block stays disabled', () => {
  const { attrs } = roundTrip('pages', 'p.yaml', 'yaml', {
    title: 'P',
    optional_content: [{ id: 'x', type: 'video', enabled: false, src: 'https://v' }],
  });

  assert.equal(attrs.optional_content[0].enabled, false);
});

test('an unknown block type stops the import rather than being dropped', () => {
  assert.throws(
    () => roundTrip('pages', 'p.yaml', 'yaml', {
      title: 'P', optional_content: [{ id: 'x', type: 'carousel', enabled: true }],
    }),
    /Unknown optional_content type: "carousel"/,
  );
});

test('a container whose members are all blank is not written back', () => {
  const { attrs } = roundTrip('pages', 'p.yaml', 'yaml', {
    title: 'P', hero_image: { image: null, quotes: [] },
  });

  assert.equal('hero_image' in attrs, false);
});

test('the slug the editor submits does not become a file key', () => {
  // `slug` is a column on `entries` and the CMS form submits it like any other
  // field — so `toRows` saw a key the registry does not model and kept it in
  // `extra`, and the exporter wrote `slug: …` into a file that never had one.
  // Every save through the editor added the line, for every collection.
  const saved = roundTrip('producers', 'neuma-records.yaml', 'yaml', {
    title: 'Neuma Records',
    slug: 'neuma-records',
  });

  assert.equal('slug' in saved.attrs, false, 'no slug key in the file');

  const rows = toRows(
    'producers',
    { filename: 'neuma-records.yaml', format: 'yaml', attrs: { title: 'Neuma Records', slug: 'neuma-records' }, body: '' },
    resolveRef,
  );
  assert.equal(rows.entry.extra, '{}', 'and nothing left in the junk drawer');
});

test('no query matches with LIKE, which D1 limits and Miniflare does not', async () => {
  // D1 refuses a LIKE pattern past a few dozen bytes as "LIKE or GLOB pattern too
  // complex". Local D1 keeps SQLite's default, so a 63-character link slug saved
  // in every test and was a 500 on the deployed CMS. A prefix is `substr`.
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('..', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const code = readFileSync(new URL(file, dir), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bLIKE\b/, `${file} matches with LIKE`);
  }
});
