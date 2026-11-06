// The field registry: what every collection stores and where each field lives.
//
// One table drives the import, the export, the CMS's save path and the site's
// queries, so there is a single answer to "where does `hero_image.quotes` go"
// rather than four that can drift. The old repo had exactly that drift —
// `cms/collections.ts` configures a `contacts.phone` no file has ever used, and
// does not configure `hero_image.position`, `links.url` or `links.date`, which
// several files do. This registry was written from an inventory of the content
// rather than from that config.
//
// A field says where its value goes:
//
//   { col: 'entries.title' }                  a column, on entries or the detail table
//   { col: 'entries.published', kind: 'published' }   present only when false
//   { col: 'entries.parent_id', ref: 'pages' }        a slug that is really a foreign key
//   { child: 'page_hero_quotes', ref: 'quotes' }      an ordered list of foreign keys
//   { child: 'blocks' }                       the optional_content system
//
// `order` is the order the keys are written back out in, at every level. It is
// authoritative: the canonical form of the content tree is what this produces,
// which is what makes the byte round-trip a proof rather than a coincidence.

/**
 * @typedef {object} Field
 * @property {string} [col]    'entries.<column>' or '<detail table>.<column>'
 * @property {string} [child]  a child table this field's list lives in
 * @property {string} [ref]    the collection a slug in this field points at
 * @property {'text'|'int'|'real'|'bool'|'published'} [kind]
 * @property {string} [label]    what the editor calls it, where deriving it reads badly
 * @property {string} [placeholder] the hint the old admin put in the empty control
 * @property {boolean} [required] marked with the red asterisk, and refused when blank
 * @property {boolean} [default] for a bool whose absence means something
 */

/**
 * @typedef {object} Collection
 * @property {string} dir            directory under content/
 * @property {string|null} detail    detail table, or null when entries is the whole record
 * @property {('md'|'yaml')[]} formats
 * @property {boolean} dated         filename carries a YYYY-MM-DD- prefix
 * @property {string[]} order        top-level keys, in the order they are written
 * @property {Record<string, Field>} fields   keyed by dotted path in the file
 * @property {string[]} list         field paths the index table shows, in order
 * @property {string} [bodyLabel]    what the markdown body is called here
 * @property {boolean} [embeds]      the body takes pictures and YouTube videos:
 *   the editor offers Image and Video, and the site draws them (`embeds.js`)
 * @property {'title'|'date-desc'|'order'} sort   the CMS list's order
 * @property {'date-asc'|'filename'|'order'} [siteSort] the site's order, where
 *   v5's build ordered the collection differently from the admin's list. The
 *   site reads `siteSort ?? sort`; the CMS reads `sort` alone.
 * @property {string[]} searchable   dotted paths whose text feeds search_doc
 * @property {string[]} [form]       the editor's field order, where it is not the
 *   `fields` order: the order the old admin's shell listed them in. `body` and
 *   `venue` are tokens for the two controls that are not registry fields. It is
 *   not `order`, which is the order keys are written to a file and is what the
 *   round trip proves — the two answer different questions and differ often.
 * @property {string} [slugPlaceholder] the hint in the empty slug control, where
 *   the title is not called "title"
 */

/** @type {Record<string, Collection>} */
export const COLLECTIONS = {
  pages: {
    dir: 'pages',
    detail: 'pages',
    formats: ['md', 'yaml'],
    dated: false,
    order: [
      'title', 'template', 'parent', 'order', 'icon', 'link_url', 'in_menu',
      'menu_title', 'background_color', 'hero_image', 'optional_content', 'published',
    ],
    fields: {
      title: { col: 'entries.title', required: true },
      template: { col: 'pages.template' },
      parent: { col: 'entries.parent_id', ref: 'pages' },
      order: { col: 'entries.sort_order', kind: 'int' },
      icon: { col: 'pages.icon', label: 'Icon (SVG)' },
      link_url: {
        col: 'pages.link_url',
        label: 'External URL',
        placeholder: 'https://… (leave blank for a normal page)',
      },
      // Absent means yes: 11 of the 29 pages never set it, and the site puts every
      // one of them in the menu. A toggle reading NULL as off said otherwise.
      in_menu: { col: 'pages.in_menu', kind: 'bool', default: true, label: 'Show in menu' },
      menu_title: {
        col: 'pages.menu_title',
        label: 'Menu title (optional)',
        placeholder: "Defaults to Title — use for stylized labels like 'John ADAMS'",
      },
      background_color: {
        col: 'pages.background_color',
        placeholder: '#0a0a0b — sample from the hero above',
      },
      'hero_image.image': { col: 'pages.hero_image', label: 'Hero image' },
      'hero_image.position': { col: 'pages.hero_position' },
      'hero_image.quotes': { child: 'page_hero_quotes', ref: 'quotes', label: 'Hero quotes' },
      optional_content: { child: 'blocks', label: 'Page blocks' },
      published: { col: 'entries.published', kind: 'published' },
    },
    // The pages index is the tree, not a table.
    list: [],
    sort: 'title',
    // Template and icon are not here: the old page editor never asked for
    // either, and a typo in a template changes how the page renders.
    form: [
      'title', 'menu_title', 'link_url', 'hero_image.image', 'hero_image.quotes',
      'background_color', 'body',
    ],
    searchable: ['title', 'menu_title'],
  },

  performances: {
    dir: 'performances',
    detail: 'performances',
    formats: ['md', 'yaml'],
    dated: true,
    order: ['title', 'location', 'latitude', 'longitude', 'event_url', 'ticket_url', 'date', 'published'],
    fields: {
      title: {
        col: 'entries.title',
        required: true,
        placeholder: 'e.g. Soloist with the Chicago Symphony Orchestra',
      },
      location: {
        col: 'performances.location',
        label: 'Venue / Location',
        placeholder: 'Start typing — Google Places will help',
      },
      latitude: { col: 'performances.latitude', kind: 'real' },
      longitude: { col: 'performances.longitude', kind: 'real' },
      event_url: { col: 'performances.event_url', label: 'Event URL' },
      ticket_url: { col: 'performances.ticket_url', label: 'Ticket URL' },
      date: { col: 'entries.date', required: true },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['date', 'title', 'location', 'published'],
    // The CMS lists the newest first; the site, as v5 did, the oldest first.
    siteSort: 'date-asc',
    form: ['title', 'date', 'venue', 'event_url', 'ticket_url', 'body'],
    bodyLabel: 'Description (markdown)',
    sort: 'date-desc',
    searchable: ['title', 'location'],
  },

  recordings: {
    dir: 'recordings',
    detail: 'recordings',
    formats: ['md', 'yaml'],
    dated: true,
    order: ['title', 'date', 'producer', 'media', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      date: { col: 'entries.date', label: 'Release date', required: true },
      'producer.producer': { col: 'recordings.producer_id', ref: 'producers', label: 'Producer' },
      'producer.catalog_number': { col: 'recordings.catalog_number', label: 'Catalog number' },
      'producer.url': { col: 'recordings.producer_url', label: 'Producer URL' },
      'media.album_artwork': { col: 'recordings.album_artwork', label: 'Album artwork' },
      'media.album_audio_sample': { col: 'recordings.album_audio_sample', label: 'Audio sample' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['date', 'title', 'published'],
    bodyLabel: 'Description (markdown)',
    sort: 'date-desc',
    searchable: ['title', 'producer.catalog_number'],
    form: [
      'title', 'date', 'body', 'media.album_artwork', 'media.album_audio_sample',
      'producer.producer', 'producer.catalog_number', 'producer.url',
    ],
  },

  news: {
    dir: 'news',
    detail: null,
    formats: ['md'],
    dated: true,
    order: ['title', 'date', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      date: { col: 'entries.date', required: true },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['date', 'title', 'published'],
    bodyLabel: 'Content (markdown)',
    embeds: true,
    sort: 'date-desc',
    searchable: ['title'],
  },

  premieres: {
    dir: 'premieres',
    detail: 'premieres',
    formats: ['yaml'],
    dated: true,
    order: ['title', 'date', 'composer', 'category', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      date: { col: 'entries.date', required: true },
      composer: { col: 'premieres.composer_id', ref: 'composers-performers' },
      category: { col: 'premieres.category_id', ref: 'premiere-categories' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['date', 'title', 'composer', 'published'],
    sort: 'date-desc',
    searchable: ['title'],
  },

  quotes: {
    dir: 'quotes',
    detail: 'quotes',
    formats: ['md'],
    dated: true,
    order: ['title', 'date', 'source', 'published'],
    fields: {
      title: {
        col: 'entries.title',
        label: 'Title / Citation',
        required: true,
        placeholder: 'e.g. Anne Midgette',
      },
      date: { col: 'entries.date', required: true },
      // May hold inline HTML: one is `The Telegraph (UK) <i>review of BBC PROMS</i>`.
      // The site renders it with html(); the CMS list shows it escaped.
      source: {
        col: 'quotes.source',
        placeholder: 'Publication, date (HTML ok: <i>FANFARE</i>, etc.)',
      },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['date', 'title', 'source', 'published'],
    bodyLabel: 'Quote (markdown)',
    // A quote's title is who said it, and ten of them say it twice — two
    // `The Washington Post`, two `William Bolcom`. A picker listing titles
    // alone offers the same name twice and names no quote at all, so an
    // option here carries the start of the quote as well.
    optionHint: 'body',
    sort: 'date-desc',
    searchable: ['title', 'source'],
  },

  'composers-performers': {
    dir: 'composers-performers',
    detail: 'composers_performers',
    // YAML only, which is what all 153 files are. Declaring `md` as well gave
    // the editor a Body field — `hasBody` is `formats.includes('md')` — beside
    // the Biography one, and not a single composer has ever had a body: a
    // bodyless entry saves as YAML, so the field could never fill itself in.
    // `formats[0]` is what a new file is named for, and that was already `yaml`
    // for a composer, so nothing about the round trip changes.
    formats: ['yaml'],
    dated: false,
    order: ['title', 'image', 'biography', 'published'],
    fields: {
      title: { col: 'entries.title', label: 'Name', required: true },
      image: { col: 'composers_performers.image' },
      // The prose field for this collection. Two of the 153 carry it; the site
      // reads `body || biography`, so the fallback stays even though nothing
      // writes a body here any more.
      biography: { col: 'composers_performers.biography', label: 'Biography (markdown)' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'published'],
    sort: 'title',
    searchable: ['title'],
    slugPlaceholder: 'auto from name',
  },

  links: {
    dir: 'links',
    detail: 'links',
    formats: ['yaml'],
    dated: false,
    order: ['title', 'link_url', 'source', 'month_year', 'url', 'date', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      link_url: { col: 'links.link_url', label: 'URL' },
      source: { col: 'links.source', placeholder: 'e.g. Sydney Morning Herald' },
      month_year: {
        col: 'links.month_year',
        label: 'Month / Year',
        placeholder: 'e.g. June 2023',
      },
      // Superseded by link_url/month_year but still on 22 and 9 files. The old
      // CMS did not configure them, so they survived only because save merged
      // onto the file. Modelled, so they survive on purpose.
      url: { col: 'links.legacy_url', label: 'URL (legacy)' },
      date: { col: 'links.legacy_date', label: 'Date (legacy)' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'source', 'month_year', 'published'],
    sort: 'title',
    searchable: ['title', 'source'],
  },

  'premiere-categories': {
    dir: 'premiere-categories',
    detail: 'premiere_categories',
    formats: ['yaml'],
    dated: false,
    order: ['title', 'icon', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      icon: { col: 'premiere_categories.icon', label: 'Icon (SVG)' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'published'],
    sort: 'title',
    searchable: ['title'],
  },

  producers: {
    dir: 'producers',
    detail: null,
    formats: ['yaml'],
    dated: false,
    order: ['title', 'published'],
    fields: {
      title: { col: 'entries.title', label: 'Name', required: true },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'published'],
    sort: 'title',
    searchable: ['title'],
    slugPlaceholder: 'auto from name',
  },

  'live-excerpts': {
    dir: 'live-excerpts',
    detail: 'live_excerpts',
    formats: ['yaml'],
    dated: false,
    order: ['title', 'composer', 'audio_sample', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      composer: { col: 'live_excerpts.composer_id', ref: 'composers-performers' },
      audio_sample: { col: 'live_excerpts.audio_sample', label: 'Audio sample' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'composer', 'published'],
    sort: 'title',
    searchable: ['title'],
  },

  contacts: {
    dir: 'contacts',
    detail: 'contacts',
    formats: ['yaml'],
    dated: false,
    order: [
      'title', 'name', 'position', 'organization', 'unit', 'address_1',
      'address_2', 'city', 'state', 'zip_code', 'email', 'image', 'published',
    ],
    fields: {
      title: {
        col: 'entries.title',
        label: 'Role / Title',
        required: true,
        placeholder: 'e.g. Booking Manager',
      },
      name: { col: 'contacts.name' },
      position: { col: 'contacts.position' },
      organization: { col: 'contacts.organization' },
      unit: { col: 'contacts.unit' },
      address_1: { col: 'contacts.address_1', label: 'Address line 1' },
      address_2: { col: 'contacts.address_2', label: 'Address line 2' },
      city: { col: 'contacts.city' },
      state: { col: 'contacts.state' },
      // TEXT, not INTEGER: '07901' has a leading zero that means something.
      zip_code: { col: 'contacts.zip_code', label: 'ZIP' },
      email: { col: 'contacts.email' },
      // It is an organization's logo, drawn from the icon sprite — `Image` is
      // what the column is called, not what an editor is choosing.
      image: { col: 'contacts.image', label: 'Logo' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'name', 'email', 'published'],
    // v5 showed contacts in file order — Manager first — and the CMS by title.
    siteSort: 'filename',
    sort: 'title',
    searchable: ['title', 'name', 'organization'],
    form: ['title', 'name', 'email', 'address_1', 'address_2', 'city', 'state', 'zip_code', 'image'],
  },

  'social-links': {
    dir: 'social-links',
    detail: 'social_links',
    formats: ['yaml'],
    dated: false,
    order: ['title', 'url', 'icon', 'order', 'published'],
    fields: {
      title: { col: 'entries.title', required: true },
      url: {
        col: 'social_links.url',
        label: 'URL',
        required: true,
        placeholder: 'https://…',
      },
      icon: { col: 'social_links.icon', label: 'Icon' },
      order: { col: 'entries.sort_order', kind: 'int', placeholder: '0' },
      published: { col: 'entries.published', kind: 'published' },
    },
    list: ['title', 'url', 'published'],
    sort: 'title',
    // The CMS lists social links by name, as the old admin did; the site draws
    // them in their `order`, as v5 did — X first.
    siteSort: 'order',
    searchable: ['title'],
  },
};

// optional_content. Ten types; between them three scalar payloads, six ordered
// lists of entries, and two ordered lists of assets.
//
// `payload` is the key order inside a block, after the id/type/enabled header
// every block shares.

/**
 * @typedef {object} BlockType
 * @property {string[]} payload         keys after id/type/enabled, in order
 * @property {Record<string, string>} [cols]   payload key -> blocks column
 * @property {{ key: string, ref: string, pull?: boolean }} [refs]  the block_refs list
 * @property {{ key: string, table: string, cols: string[] }} [rows] block_files / block_photos
 */

/** @type {Record<string, BlockType>} */
export const BLOCK_TYPES = {
  // In the old picker's order. `label` and `labels` are what the old admin
  // called a type and its fields where deriving one from the key reads badly:
  // "Composer performer biographies", "Src", "Selected news items".
  content: { payload: ['content'], cols: { content: 'content' } },
  quotes: { payload: ['quotes'], refs: { key: 'quotes', ref: 'quotes', pull: true } },
  video: {
    payload: ['src'],
    cols: { src: 'src' },
    labels: { src: 'Source (embed URL)' },
  },
  live_excerpts: {
    payload: ['image', 'audio_samples'],
    cols: { image: 'image' },
    refs: { key: 'audio_samples', ref: 'live-excerpts' },
  },
  news: {
    payload: ['selected_news_items'],
    refs: { key: 'selected_news_items', ref: 'news' },
    labels: { selected_news_items: 'News items' },
  },
  recordings: { payload: ['recordings'], refs: { key: 'recordings', ref: 'recordings' } },
  external_links: { payload: ['links'], refs: { key: 'links', ref: 'links' } },
  composer_performer_biographies: {
    label: 'Composer bios',
    payload: ['composers_performers'],
    refs: { key: 'composers_performers', ref: 'composers-performers' },
    labels: { composers_performers: 'Composers / performers' },
  },
  photo_downloads: {
    payload: ['photos'],
    rows: { key: 'photos', table: 'block_photos', cols: ['asset'] },
  },
  file_downloads: {
    payload: ['files'],
    rows: { key: 'files', table: 'block_files', cols: ['file', 'title'] },
  },
};

/** Every collection name, in the order the CMS sidebar lists them. */
export const COLLECTION_NAMES = Object.keys(COLLECTIONS);

/**
 * @param {string} name
 * @returns {Collection}
 */
export function collectionOf(name) {
  const c = COLLECTIONS[name];
  if (!c) throw new Error(`Unknown collection: ${name}`);
  return c;
}
