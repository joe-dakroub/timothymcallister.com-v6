// The editor form, in both directions, driven by the registry.
//
// `editorModel` turns an entry's rows into fields to render; `readForm` turns the
// submission back into the file-shaped object `saveEntry` maps to rows. A field
// added to `schema.js` appears in the form and is saved, with nothing written
// here — the same property that gives thirteen collections one save path.

import { BLOCK_TYPES, collectionOf } from '@tmc/content/schema';
import { toRows } from '@tmc/content/rows';
import { fieldLabel } from './labels.js';
import { BLOCK_ICONS } from './block-icons.js';

/** Payload keys that want more than one line. */
const LONG = new Set(['content', 'biography']);

/** What the old admin put in a block field's placeholder, kept verbatim. */
const BLOCK_PLACEHOLDERS = { src: 'https://www.youtube.com/embed/…' };

/** Where a block's media and file rows upload to, as the old block shells declared. */
const BLOCK_FOLDERS = { image: 'hero-images', file: 'biographies', asset: 'downloads' };

/**
 * The three fields a venue search fills. They are grouped so `place-autocomplete`
 * can wrap all of them — it sets all three from one selection, and wrapping them
 * individually would mean three elements arguing over one answer.
 */
const VENUE = new Set(['location', 'latitude', 'longitude']);

/**
 * Fields the editor round-trips without showing.
 *
 * Each is in the model on purpose and out of the form on purpose, which are two
 * different questions. `parent` and `order` on a page are what the tree at
 * `/pages` sets, by dragging a row or pressing its arrows, and a second place to
 * type them is a second answer to the same question. `links.url` and
 * `links.date` are superseded by `link_url` and `month_year` but still on 22 and
 * 9 files, and `hero_image.position` is on one page — which has no hero image.
 * A contact's `position`, `organization` and `unit`, and a page's `template`
 * and `icon`, are the same case: the files carry them and the site renders them,
 * and the old editor never asked for them. The admin this replaces showed none
 * of these, and dropping them from the model instead would fail the half of the
 * migration check that cannot be fooled.
 *
 * They render as a hidden input carrying the stored value, so a save writes back
 * what it read. Leaving them out of the form entirely would have `readForm` see
 * an absent field and write NULL over it.
 */
const HIDDEN = new Set([
  'pages.parent',
  'pages.order',
  'pages.template',
  'pages.icon',
  'pages.hero_image.position',
  'links.url',
  'links.date',
  'contacts.position',
  'contacts.organization',
  'contacts.unit',
]);

/**
 * Fields the old editor put in the right-hand column, above Published: whether a
 * page is in the site menu, and where a social link sits in the row of icons.
 * Both are about placement rather than content.
 */
const SIDEBAR = new Set(['pages.in_menu', 'social-links.order']);

/**
 * Where a new page goes. The old editor gave a new page this parent and no way
 * to change it — the tree at `/pages` moves it afterwards — because nearly every
 * page added since launch has been a concerto.
 */
const NEW_PAGE_PARENT = 'concerto-offerings';

/** Fields whose value is an R2 key rather than text. */
const MEDIA = /(^|\.)(image|icon|album_artwork|album_audio_sample|audio_sample)$/;

/**
 * Where each media field uploads to. The old CMS declared these per field in the
 * fourteen HTML shells; there is one table now because there is one editor.
 */
const FOLDERS = {
  'hero_image.image': 'hero-images',
  icon: 'icons',
  image: 'composer-performer-images',
  'contacts.image': 'icons',
  'media.album_artwork': 'recording-images',
  'media.album_audio_sample': 'recordings',
  audio_sample: 'live-excerpts',
};

const folderFor = (path, collection) =>
  FOLDERS[`${collection}.${path}`] ?? FOLDERS[path] ?? 'downloads';

/**
 * What a media field's file chooser offers, as the old shells declared it: an
 * audio sample takes audio, an icon takes SVG only — it is drawn into the sprite
 * — and everything else takes an image. A contact's logo is in the icons folder
 * but was always `image/*`, because it is called `image`.
 */
const acceptFor = (path) =>
  /audio_sample$/.test(path) ? 'audio/*' : path === 'icon' ? '.svg,image/svg+xml' : 'image/*';

/** Fields that are a URL rather than any old text. */
const URLS = /(^|\.)(url|link_url|event_url|ticket_url|producer_url|legacy_url)$/;

/**
 * Named like URLs and holding prose. 77 of a performance's ticket links and 30
 * of its event links are sentences — "Free and open to the public", a line of
 * markup with a real link inside it, one with a line break — because the old
 * site put the value into `href` and the text landed in the page by accident.
 * As `<input type="url">` the browser refused the whole form, so none of those
 * concerts could be saved at all; and an `<input>` drops a newline. A two-row
 * textarea takes any text and keeps its lines. Every other column the pattern
 * above matches holds only absolute URLs, and keeps the URL control.
 */
const PROSE = new Set(['performances.event_url', 'performances.ticket_url']);

/** A required text box must hold more than spaces, which `required` alone lets through. */
const NOT_BLANK = '.*\\S.*';

/** Which control a field gets. Only `date` needs the collection to decide. */
function controlFor(path, field, collection) {
  if (HIDDEN.has(`${collection}.${path}`)) return 'hidden';
  if (field.child === 'page_hero_quotes') return 'refs';
  if (field.ref) return 'ref';
  if (MEDIA.test(path)) return 'media';
  if (field.kind === 'bool') return 'checkbox';
  // A concert has a wall-clock time as well as a day, and `<input type="date">`
  // silently drops it — so those get a date and a time control.
  if (path === 'date') return collection === 'performances' ? 'datetime' : 'date';
  if (path === 'parent') return 'parent';
  if (path === 'background_color') return 'color';
  if (path === 'email') return 'email';
  if (PROSE.has(`${collection}.${path}`)) return 'prose';
  if (URLS.test(path)) return 'url';
  if (path.endsWith('biography') || path === 'content') return 'textarea';
  return 'text';
}

/**
 * What a field says when the browser refuses its value, shown under it once the
 * editor has left it or tried to save. One sentence per control, written for the
 * constraint the control carries; a field with none says nothing.
 *
 * @param {string} control
 * @param {any} field
 * @param {string} label
 */
function messageFor(control, field, label) {
  if (control === 'url') return 'Enter a full web address, starting with https://.';
  if (control === 'email') return 'Enter an email address, like name@example.com.';
  if (field.kind === 'int') return 'Enter a whole number, like 3.';
  if (!field.required) return '';
  if (control === 'text') return `${label} is required. Spaces alone do not count.`;
  return `${label} is required.`;
}

/**
 * @param {any} db
 * @param {string} collection
 * @param {{ entry: any, detail: any, heroQuotes: number[], blocks: any[] } | null} rows
 * @param {{ invalid?: string }} [options]  the field a refused save was about
 */
export async function editorModel(db, collection, rows, { invalid = '' } = {}) {
  const c = collectionOf(collection);
  const fields = [];
  const needed = new Set();

  for (const [path, field] of Object.entries(c.fields)) {
    if (field.kind === 'published' || field.child === 'blocks') continue;
    if (field.ref || field.child === 'page_hero_quotes') needed.add(field.ref);

    const [table, column] = field.col?.split('.') ?? [];
    const value = field.child === 'page_hero_quotes'
      ? (rows?.heroQuotes ?? [])
      : table === 'entries' ? rows?.entry?.[column] : rows?.detail?.[column];

    const label = field.label ?? fieldLabel(path);
    const control = controlFor(path, field, collection);
    const message = messageFor(control, field, label);

    fields.push({
      path,
      name: path,
      // The registry's own label where it has one — the old CMS named several
      // of these by hand, and deriving them gave "Hero image image".
      label,
      control,
      venue: collection === 'performances' && VENUE.has(path),
      refCollection: field.ref ?? '',
      folder: folderFor(path, collection),
      accept: acceptFor(path),
      required: Boolean(field.required),
      placeholder: field.placeholder ?? '',
      // A whole number, typed into a text box as the old editor had it. The box
      // refuses anything else: the column is an INTEGER, and "first" in a
      // social link's order was saved as nothing, with no word said.
      numeric: field.kind === 'int',
      // The pattern a text box carries: a whole number, or — on a required
      // field — anything that is not only spaces. Those passed `required` and
      // were refused by the save, which cost the editor everything they typed.
      pattern: field.kind === 'int' ? '-?[0-9]+' : field.required && control === 'text' ? NOT_BLANK : '',
      // The text under the field when the browser refuses it, and its id for
      // `aria-errormessage`. Empty for a field with no constraint.
      message,
      errorId: message ? `e-${path}` : '',
      // The save was refused over this field, and the flash says why.
      invalid: invalid === path,
      value: value ?? (field.child ? [] : ''),
      // A datetime is two controls over one column.
      date: String(value ?? '').slice(0, 10),
      time: /\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})/.exec(String(value ?? ''))?.[1] ?? '',
      // A bool that was never set falls back to what the site assumes about it.
      checked: field.kind === 'bool' ? (value == null ? Boolean(field.default) : value === 1) : false,
      wrap: field.kind === 'bool' ? 'field field-toggle' : 'field',
    });
  }

  // Every option list in one query rather than one per field. The largest of
  // these is 153 rows, so holding them all is cheaper than being clever.
  const options = await optionsFor(db, [...needed].filter(Boolean));
  for (const field of fields) {
    const all = field.refCollection ? options.get(field.refCollection) ?? [] : [];
    // Only the multi-select carries an order. A single ref is one answer, and
    // listing it out of alphabetical order in a dropdown would only be odd.
    field.options = field.control === 'refs' && Array.isArray(field.value)
      ? inChosenOrder(all, field.value)
      : all;
    field.selected = new Set(Array.isArray(field.value) ? field.value : [field.value]);
  }

  // A new page starts under the concerto list, as it did in the old editor.
  // The parent is a hidden field, so this is the value it carries.
  if (collection === 'pages' && !rows) {
    const parent = fields.find((f) => f.path === 'parent');
    const id = await db.prepare(
      "SELECT id FROM entries WHERE collection = 'pages' AND slug = ?",
    ).bind(NEW_PAGE_PARENT).first('id');
    if (parent && id != null) parent.value = id;
  }

  const venue = fields.filter((f) => f.venue);
  const side = fields.filter((f) => SIDEBAR.has(`${collection}.${f.path}`));
  const main = fields.filter((f) => !f.venue && !side.includes(f));

  // The body and the venue search are controls rather than registry fields, so
  // they join the list as slots the template draws by `control` — which is what
  // lets a recording's description sit third, where the old editor put it,
  // rather than wherever a separate block of markup happened to be.
  const slot = (control, label) => ({
    ...BLANK, path: control, name: control, control, label,
    // The venue search brings its own `.field` box; the body does not.
    wrap: control === 'venue' ? 'field-slot' : 'field',
  });
  const slots = {
    venue: venue.length ? slot('venue', 'Venue / Location') : null,
    body: c.formats.includes('md') ? { ...slot('body', c.bodyLabel ?? 'Body'), embeds: Boolean(c.embeds) } : null,
  };

  return {
    fields: inFormOrder(main, c.form, slots),
    venue,
    side,
    // "Description (markdown)" on a performance, "Quote (markdown)" on a quote —
    // the old admin named the body per collection, and it reads better than one
    // word that fits none of them.
    body: rows?.entry?.body ?? '',
    published: rows ? rows.entry.published === 1 : true,
    slugPlaceholder: c.slugPlaceholder ?? 'auto from title',
  };
}

/** Every key a field carries, empty — so a slot is the same shape as a field. */
const BLANK = {
  venue: false, refCollection: '', folder: '', accept: '', required: false, placeholder: '', numeric: false,
  embeds: false,
  pattern: '', message: '', errorId: '', invalid: false,
  value: '', date: '', time: '', checked: false, options: [], selected: new Set(),
};

/**
 * A refused save's submission, as the rows the editor renders from.
 *
 * A save that fails writes nothing, so the loader has only the database to draw
 * from — and a new entry came back blank, an existing one as it was before the
 * edit. This is the same mapping the save itself runs, so the form comes back
 * holding exactly what was sent. The stored entry supplies what a form does not
 * carry: its id and its filename.
 *
 * @param {string} collection
 * @param {{ attrs: Record<string, any>, body: string }} posted
 * @param {{ entry: any } | null} stored
 */
export function postedRows(collection, posted, stored) {
  const filename = stored?.entry?.filename ?? '';
  const rows = toRows(collection, { filename, format: 'md', attrs: posted.attrs, body: posted.body }, (_c, value) => Number(value));
  return { ...rows, entry: { ...stored?.entry, ...rows.entry, id: stored?.entry?.id ?? 0 } };
}

/**
 * The editor's order: the registry's `form` list where it has one, then anything
 * that list does not name — a hidden field, or one added to the registry since —
 * in registry order. Without a list, the fields come first and then the venue
 * and the body, which is where every other old shell put them.
 *
 * @param {any[]} fields
 * @param {string[]|undefined} form
 * @param {Record<string, any>} slots
 */
function inFormOrder(fields, form, slots) {
  const all = [...fields, ...Object.values(slots).filter(Boolean)];
  if (!form) return all;

  const byPath = new Map(all.map((f) => [f.path, f]));
  const listed = form.map((path) => byPath.get(path)).filter(Boolean);
  const taken = new Set(listed);
  return [...listed, ...all.filter((f) => !taken.has(f))];
}

/**
 * The block editor's model.
 *
 * Ten heterogeneous block types were 620 lines of client state in the old admin
 * (`_app.js:1998-2620`). Here each block is a fieldset in the page's own form, and
 * add, remove and move are submit buttons — so the whole thing works with
 * JavaScript off and there is no second copy of a block's shape in the browser.
 *
 * @param {any} db
 * @param {any[]} blocks  rows from `getEntry`
 */
export async function blockModel(db, blocks) {
  const needed = new Set();
  for (const type of Object.values(BLOCK_TYPES)) if (type.refs) needed.add(type.refs.ref);
  const options = await optionsFor(db, [...needed]);

  const model = (blocks ?? []).map((block, index) => describeBlock(block, index, options));
  // Known only once the list is, so the last block's move-down is disabled
  // rather than being a button that quietly does nothing.
  for (const block of model) {
    block.last = block.index === model.length - 1;
    // Move down, as a drop one place lower. Named here because `each` gives
    // the block and not its neighbours.
    block.moveDown = block.last ? '' : `block:move:${block.index}:${block.index + 1}`;
  }

  return {
    blocks: model,
    // The picker. Ordered as the registry declares them, which groups the three
    // scalar types before the six reference lists.
    types: Object.entries(BLOCK_TYPES).map(([type, def]) => ({
      type,
      label: def.label ?? fieldLabel(type),
      icon: BLOCK_ICONS[type] ?? '',
    })),
  };
}

function describeBlock(block, index, options) {
  const type = BLOCK_TYPES[block.type] ?? { payload: [] };
  // The rows arrive ordered by position, and that order is the list's — so it is
  // kept as a list as well as a set. A set alone is what lost it.
  const chosen = (block.refs ?? []).map((r) => r.entry_id);
  const selected = new Set(chosen);
  const pulled = new Set((block.refs ?? []).filter((r) => r.pull === 1).map((r) => r.entry_id));

  return {
    index,
    type: block.type,
    label: type.label ?? fieldLabel(block.type),
    // What the old editor showed beside the label so a collapsed block still
    // said what was in it. Named from the option list, because a ref row carries
    // an id and nothing else.
    summary: summarise(block, type, titlesOf(type, options, chosen)),
    enabled: block.enabled !== 0,
    legacyId: block.legacy_id ?? '',
    first: index === 0,
    // Counted from one, for the names of the controls on its row: every block
    // of a type has the same label, so "Video" alone would name three buttons.
    number: index + 1,
    // Move up, as a drop one place higher — the same intent a drag submits.
    moveUp: index === 0 ? '' : `block:move:${index}:${index - 1}`,
    moveDown: '',
    last: false,

    scalars: type.payload
      .filter((key) => type.cols?.[key])
      .map((key) => ({
        key,
        label: type.labels?.[key] ?? fieldLabel(key),
        value: block[type.cols[key]] ?? '',
        long: LONG.has(key),
        media: MEDIA.test(key),
        folder: BLOCK_FOLDERS[key] ?? 'downloads',
        accept: acceptFor(key),
        placeholder: BLOCK_PLACEHOLDERS[key] ?? '',
      })),

    refs: type.refs
      ? {
        key: type.refs.key,
        label: type.labels?.[type.refs.key] ?? fieldLabel(type.refs.key),
        collection: type.refs.ref,
        pull: Boolean(type.refs.pull),
        // Built here rather than in the template: an expression there cannot hold
        // a nested template literal.
        pullName: type.refs.pull ? `blocks[${index}].pull` : '',
        options: inChosenOrder(options.get(type.refs.ref) ?? [], chosen).map((o) => ({
          ...o,
          on: selected.has(o.id),
          // Carried on the option so the picker can draw the per-row switch from
          // the select alone. Two quotes on one page are pull quotes, and an
          // unrelated save must not drop that.
          pull: pulled.has(o.id),
        })),
        pulled: [...pulled],
      }
      : null,

    // One blank row is always offered, so adding a file needs no extra round trip
    // — it is the "+ Add file" button of the old widget, already in place. The
    // row's index is carried rather than derived: `each` gives the item, not its
    // position, and these names have to be indexed to come back as a list.
    files: type.rows?.table === 'block_files'
      ? [...(block.files ?? []).map((f) => ({ file: f.file, title: f.title ?? '' })), { file: '', title: '' }]
        .map((row, index) => ({ ...row, index, number: index + 1, folder: BLOCK_FOLDERS.file }))
      : null,

    photos: type.rows?.table === 'block_photos'
      ? [...(block.photos ?? []).map((p) => p.asset), ''].map((asset, index) => ({
        asset, index, number: index + 1, folder: BLOCK_FOLDERS.asset,
      }))
      : null,
  };
}

/**
 * The chosen titles, in the order the block stores them.
 *
 * Filtering the option list by a set of ids gave them back in the option list's
 * order, which is by title — so a collapsed block summarised its quotes
 * alphabetically while the chips under it were in the order they render on the
 * site, and the two disagreed on screen.
 *
 * @param {any} type
 * @param {Map<string, any[]>} options
 * @param {number[]} chosen  the ids this block holds, in order
 */
const titlesOf = (type, options, chosen) => {
  if (!type.refs) return [];

  const byId = new Map((options.get(type.refs.ref) ?? []).map((o) => [o.id, o.title]));
  return chosen.map((id) => byId.get(id)).filter(Boolean);
};

function summarise(block, type, names) {
  if (type.refs) {
    return names.length
      ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '')
      : 'Nothing chosen';
  }
  if (type.rows) {
    // Both arrays are always present, so `??` would pick the empty one.
    const rows = (block.files ?? []).length + (block.photos ?? []).length;
    return rows === 1 ? '1 item' : `${rows} items`;
  }
  const first = type.payload.map((key) => block[type.cols?.[key] ?? key]).find(Boolean);
  return first ? String(first).replace(/\s+/g, ' ').slice(0, 60) : '';
}

/**
 * An option list with the chosen ones first, in the order this entry stores them.
 *
 * `slug-picker` reads the selected `<option>` elements in document order, and
 * `getAll` submits them the same way — so the option order *is* the stored
 * order, and sorting by title alone threw it away. A page's hero quotes rendered
 * alphabetically, and the next save wrote that back: the list on the site
 * silently reordered itself because somebody edited the title.
 *
 * @param {any[]} all      every option, by title
 * @param {any[]} chosen   the ids this entry holds, in order
 */
function inChosenOrder(all, chosen) {
  const byId = new Map(all.map((option) => [option.id, option]));
  const first = chosen.map((id) => byId.get(id)).filter(Boolean);
  const taken = new Set(first.map((option) => option.id));

  return [...first, ...all.filter((option) => !taken.has(option.id))];
}

/**
 * The first words of a body, as one line of plain text.
 *
 * The bodies this reads are markdown that may carry inline HTML — `<i>` around a
 * publication is the common one — so the tags come out rather than into a
 * `textContent`, where they would read as their own words. 200 characters is all
 * the query asks for; this cuts at the last space inside 72 so a hint never ends
 * mid-word.
 *
 * @param {string} body
 */
function excerpt(body) {
  const line = String(body ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (line.length <= 72) return line;

  const cut = line.slice(0, 72);
  return `${cut.slice(0, cut.lastIndexOf(' ') + 1 || 72).trim()}…`;
}

async function optionsFor(db, collections) {
  if (!collections.length) return new Map();

  // `substr` in the query rather than a slice here: the largest option list is
  // 153 rows and some of those bodies are long, and a hint never needs more.
  const { results } = await db.prepare(
    `SELECT id, collection, title, substr(body, 1, 200) AS body FROM entries
     WHERE collection IN (${collections.map(() => '?').join(',')})
     ORDER BY title, id`,
  ).bind(...collections).all();

  const out = new Map(collections.map((name) => [name, []]));
  for (const row of results) {
    // `title` stays what it was — a block's summary line reads better as a list
    // of names — and `label` is what a picker shows.
    const hint = collectionOf(row.collection).optionHint === 'body' ? excerpt(row.body) : '';
    out.get(row.collection).push({
      id: row.id,
      collection: row.collection,
      title: row.title,
      hint,
      label: hint ? `${row.title} — ${hint}` : row.title,
    });
  }
  return out;
}

/**
 * A submitted form, as the file-shaped object `saveEntry` takes.
 *
 * Reference fields carry ids, so nothing here resolves a slug. `getAll` keeps the
 * order of a multi-select, which is the order the list is stored in and the order
 * it renders on the site.
 *
 * @param {string} collection
 * @param {FormData} form
 */
/**
 * A string as it was typed, not as the form encoded it.
 *
 * A `<textarea>` submits its value with CRLF line breaks — the HTML spec's own
 * normalisation — while the API value, the database and every content file use
 * LF. Without this, saving an entry rewrote every line of its body with a
 * carriage return on the end: invisible in the editor, invisible on the site,
 * and a changed line in all 731 bodies the next time anything diffed them.
 *
 * @param {FormDataEntryValue|null} value
 */
const text = (value) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '');

export function readForm(collection, form) {
  const c = collectionOf(collection);
  const attrs = {};

  for (const [path, field] of Object.entries(c.fields)) {
    if (field.kind === 'published') continue;
    if (field.child === 'blocks') continue;

    if (field.child === 'page_hero_quotes') {
      setDeep(attrs, path, form.getAll(path).filter(Boolean).map(Number));
      continue;
    }

    const raw = form.get(path);

    // A performance's date arrives as two controls. Recombined here rather than
    // in the template, because what is stored is one string.
    const time = form.get(`${path}__time`);
    if (typeof time === 'string' && typeof raw === 'string' && raw) {
      setDeep(attrs, path, time ? `${raw} ${time}` : raw);
      continue;
    }

    if (field.kind === 'bool') {
      // An unchecked box sends nothing at all, which is the one case where
      // "absent" and "false" have to mean the same thing.
      setDeep(attrs, path, raw != null);
      continue;
    }

    const value = text(raw).trim();
    setDeep(attrs, path, value === '' ? null : value);
  }

  // Only ever stored when false, so only ever sent when false.
  if (!form.get('published')) attrs.published = false;

  // The slug lives on `entries` rather than in a collection's field list, so the
  // loop above never sees it. Blank means "derive it from the title", which is
  // what `saveEntry` does when it is absent — so an empty box is not a slug of
  // `''`, it is the same as not having typed one.
  const slug = String(form.get('slug') ?? '').trim();
  if (slug) attrs.slug = slug;

  if (c.fields.optional_content) attrs.optional_content = readBlocks(form);

  return { attrs, body: text(form.get('body')) };
}

/**
 * The submitted blocks, in the shape `toRows` reads — the same shape the YAML
 * had. Names are flat and indexed (`blocks[2].src`), because that is what a form
 * can express without JavaScript holding a parallel model of the page.
 *
 * @param {FormData} form
 */
export function readBlocks(form) {
  const indices = new Set();
  for (const name of form.keys()) {
    const match = /^blocks\[(\d+)\]/.exec(name);
    if (match) indices.add(Number(match[1]));
  }

  return [...indices].sort((a, b) => a - b).flatMap((i) => {
    // Raw, because two readings below are about *absence*: an unchecked box
    // sends nothing, and `text()` would turn that into `''` — which is not
    // `null`, so every block would come back enabled. Newlines are normalised
    // where a value is kept, not where one is tested for.
    const at = (key) => form.get(`blocks[${i}].${key}`);
    const typeName = String(at('type') ?? '');
    const type = BLOCK_TYPES[typeName];
    // A row whose type is gone is dropped rather than saved as something else.
    if (!type) return [];

    const block = {
      id: String(at('legacy_id') ?? '') || undefined,
      type: typeName,
      enabled: at('enabled') != null,
    };

    for (const key of Object.keys(type.cols ?? {})) {
      const value = text(at(key)).trim();
      if (value) block[key] = value;
    }

    if (type.refs) {
      const pulled = new Set(form.getAll(`blocks[${i}].pull`).map(Number));
      block[type.refs.key] = form.getAll(`blocks[${i}].${type.refs.key}`)
        .filter(Boolean)
        .map(Number)
        .map((id) => (pulled.has(id) ? { slug: id, pull: true } : id));
    }

    if (type.rows?.table === 'block_files') {
      block.files = rowsOf(form, i, ['file', 'title']).filter((row) => row.file);
    }
    if (type.rows?.table === 'block_photos') {
      block.photos = rowsOf(form, i, ['asset']).map((row) => row.asset).filter(Boolean);
    }

    return [block];
  });
}

function rowsOf(form, blockIndex, keys) {
  const rows = [];
  for (let n = 0; ; n++) {
    // Read raw: an absent field is `null`, and that is what says there is no
    // row `n` and the loop is over. Normalising here instead turned every
    // absent field into `''`, and the loop ran until the process ran out of
    // memory. Newlines are fixed below, where the value is kept.
    const values = keys.map((key) => form.get(`blocks[${blockIndex}].rows[${n}].${key}`));
    if (values.every((v) => v == null)) break;
    rows.push(Object.fromEntries(keys.map((key, k) => {
      const value = text(values[k]).trim();
      return [key, value === '' ? null : value];
    })));
  }
  return rows;
}

/**
 * Add, remove or move a block, given what was submitted. The mutation happens on
 * the parsed list and the whole page is then saved — so a block operation is a
 * save, and there is no half-applied state to reconcile.
 *
 * @param {any[]} blocks
 * @param {string} intent  'block:add:video' | 'block:remove:2' | 'block:up:2'
 *                         | 'block:row:2:1' (drop row 1 of block 2)
 */
export function applyBlockIntent(blocks, intent) {
  const [, verb, argument, extra] = intent.split(':');

  // A file or photo row is dropped by its position, because a blank path already
  // means "gone" — this is the ✕ the old widget had, without a client model.
  if (verb === 'row') {
    const at = Number(argument);
    const row = Number(extra);
    return blocks.map((block, i) => {
      if (i !== at) return block;
      if (block.files) return { ...block, files: block.files.filter((_, n) => n !== row) };
      if (block.photos) return { ...block, photos: block.photos.filter((_, n) => n !== row) };
      return block;
    });
  }

  if (verb === 'add') {
    // `crypto.randomUUID` is available on every runtime this app runs on. The old
    // ids were 8 characters of base36, and nothing reads them but the round trip.
    return [...blocks, { id: crypto.randomUUID().slice(0, 8), type: argument, enabled: true }];
  }

  const at = Number(argument);
  if (verb === 'remove') return blocks.filter((_, i) => i !== at);

  // The old block menu's Duplicate: a copy directly below, with an id of its own
  // and everything else — refs, pull flags, file rows — carried over.
  if (verb === 'duplicate' && blocks[at]) {
    const copy = { ...structuredClone(blocks[at]), id: crypto.randomUUID().slice(0, 8) };
    return [...blocks.slice(0, at + 1), copy, ...blocks.slice(at + 1)];
  }

  // Move to top, Move to bottom, and a drag, which says where it let go.
  const to = verb === 'top' ? 0 : verb === 'bottom' ? blocks.length - 1 : verb === 'move' ? Number(extra) : NaN;
  if (!Number.isInteger(to) || to < 0 || to >= blocks.length || to === at || !blocks[at]) return blocks;

  const moved = [...blocks];
  const [block] = moved.splice(at, 1);
  moved.splice(to, 0, block);
  return moved;
}

/**
 * Which block to open and put on screen after an operation, or -1 for none.
 *
 * Every block operation is a save and a reload, and the old editor did them in
 * place — so the block that was just added, copied, moved or had a file row
 * removed is the one the editor was looking at, and it comes back open.
 *
 * @param {string} intent
 * @param {number} count  blocks after the operation
 */
export function blockToShow(intent, count) {
  const [, verb, a, b] = intent.split(':');
  const at = Number(a);
  const shown = {
    add: count - 1,
    duplicate: at + 1,
    top: 0,
    bottom: count - 1,
    move: Number(b),
    row: at,
  }[verb];
  return Number.isInteger(shown) && count > 0 ? Math.min(Math.max(shown, 0), count - 1) : -1;
}

function setDeep(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (const part of parts.slice(0, -1)) {
    cur[part] ??= {};
    cur = cur[part];
  }
  cur[parts.at(-1)] = value;
}
