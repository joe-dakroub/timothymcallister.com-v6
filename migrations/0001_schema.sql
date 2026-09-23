-- Class-table inheritance: `entries` carries the identity every collection shares,
-- a detail table carries the fields one collection adds, and anything repeating
-- gets a join table. Every cross-collection reference is a foreign key into
-- entries(id) — that single identity target is why a block's reference to a quote,
-- a news item, a recording or a composer is one FK column and not six.
--
-- ON DELETE RESTRICT is the design claim in SQL: a delete that would dangle a
-- reference fails at the database. PRAGMA foreign_keys is on by default in D1 and
-- there is a test asserting it, because silently-off turns all of this into comments.

CREATE TABLE entries (
  id         INTEGER PRIMARY KEY,           -- rowid; entries_fts indexes it
  collection TEXT    NOT NULL,              -- the on-disk directory name: 'live-excerpts'
  slug       TEXT    NOT NULL,
  filename   TEXT    NOT NULL,              -- name at import; keeps the round-trip honest
  format     TEXT    NOT NULL CHECK (format IN ('md', 'yaml')),
  title      TEXT    NOT NULL,
  date       TEXT,                          -- 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM'; sorts lexically
  published  INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  sort_order INTEGER,
  parent_id  INTEGER REFERENCES entries(id) ON DELETE RESTRICT,
  body       TEXT    NOT NULL DEFAULT '',
  search_doc TEXT    NOT NULL DEFAULT '',   -- every searchable string; saveEntry maintains it
  extra      TEXT    NOT NULL DEFAULT '{}', -- keys the schema does not model. Never queried.
  updated_at TEXT    NOT NULL,
  UNIQUE (collection, slug)
);

CREATE INDEX entries_by_collection ON entries (collection, date DESC);
CREATE INDEX entries_by_parent     ON entries (parent_id, sort_order);

-- The eleven collections that add fields. news and producers add none, so they
-- have no detail table: an entries row is the whole record.

CREATE TABLE pages (
  entry_id         INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  template         TEXT,
  in_menu          INTEGER,
  menu_title       TEXT,
  icon             TEXT,
  background_color TEXT,
  link_url         TEXT,                    -- set on nav-only entries, which never render
  hero_image       TEXT,                    -- an R2 key; the hero's quotes are a join table
  hero_position    TEXT                     -- 'center center', on one page. Predates `assets`.
);

CREATE TABLE performances (
  entry_id   INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  location   TEXT,
  latitude   REAL,
  longitude  REAL,
  event_url  TEXT,
  ticket_url TEXT                           -- not always a URL: one holds a price list
);

CREATE TABLE recordings (
  entry_id            INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  producer_id         INTEGER REFERENCES entries(id) ON DELETE RESTRICT,
  catalog_number      TEXT,
  producer_url        TEXT,
  album_artwork       TEXT,
  album_audio_sample  TEXT
);

CREATE TABLE quotes (
  entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  source   TEXT                             -- may hold inline HTML: <i>FANFARE</i>
);

CREATE TABLE premieres (
  entry_id    INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  composer_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE RESTRICT,
  category_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE RESTRICT
);

CREATE TABLE premiere_categories (
  entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  icon     TEXT
);

CREATE TABLE composers_performers (
  entry_id  INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  image     TEXT,
  biography TEXT                            -- the body when the file has none
);

CREATE TABLE links (
  entry_id    INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  source      TEXT,
  month_year  TEXT,                         -- 'September 2013', display only
  link_url    TEXT,
  legacy_url  TEXT,                         -- the pre-rename `url` key, still on 22 files
  legacy_date TEXT                          -- the pre-rename `date` key, still on 9
);

CREATE TABLE live_excerpts (
  entry_id     INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  composer_id  INTEGER REFERENCES entries(id) ON DELETE RESTRICT,
  audio_sample TEXT
);

CREATE TABLE contacts (
  entry_id     INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  name         TEXT,
  organization TEXT,
  position     TEXT,
  address_1    TEXT,
  address_2    TEXT,
  unit         TEXT,
  city         TEXT,
  state        TEXT,
  zip_code     TEXT,                        -- TEXT: leading zeros are real, '07901'
  email        TEXT,
  image        TEXT
);

CREATE TABLE social_links (
  entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  url      TEXT,
  icon     TEXT
);

-- A page's hero carries an ordered list of quotes.

CREATE TABLE page_hero_quotes (
  page_id  INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  quote_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE RESTRICT,
  PRIMARY KEY (page_id, position)
);

-- optional_content. Ten block types, three scalar payloads between them, and six
-- that are an ordered list of entries — which is one table, because entries is one
-- FK target.

CREATE TABLE blocks (
  id        INTEGER PRIMARY KEY,
  page_id   INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  type      TEXT    NOT NULL,
  enabled   INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  legacy_id TEXT,                           -- the 8-char base36 id from the YAML
  src       TEXT,                           -- video
  image     TEXT,                           -- live_excerpts
  content   TEXT,                           -- content (markdown)
  UNIQUE (page_id, position)
);

CREATE TABLE block_refs (
  block_id INTEGER NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE RESTRICT,
  pull     INTEGER NOT NULL DEFAULT 0 CHECK (pull IN (0, 1)),   -- the { slug, pull } quote form
  PRIMARY KEY (block_id, position)
);

CREATE INDEX block_refs_incoming ON block_refs (entry_id);

CREATE TABLE block_files (
  block_id INTEGER NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file     TEXT    NOT NULL,
  title    TEXT,
  PRIMARY KEY (block_id, position)
);

CREATE TABLE block_photos (
  block_id INTEGER NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  asset    TEXT    NOT NULL,
  PRIMARY KEY (block_id, position)
);

-- Media metadata, keyed by R2 object key. The bytes stay in R2.

CREATE TABLE assets (
  key         TEXT PRIMARY KEY,
  alt         TEXT,
  focal_point TEXT,                         -- '65% 35%'; the build turns it into a gravity
  attribution TEXT
);

CREATE TABLE site (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Every incoming reference in the system, derived rather than maintained. This is
-- what the old _refs.json manifest was, except the database computes it and cannot
-- be wrong about it.
--
-- Split across two views because **D1 allows at most 5 terms in one compound
-- SELECT** — a 7-term UNION ALL fails with `too many terms in compound SELECT`.
-- Measured, not documented. A view reference counts as one term, so nesting is the
-- way to go past it.

CREATE VIEW incoming_direct AS
  SELECT page_id AS from_id, quote_id AS to_id, 'hero quote' AS site
    FROM page_hero_quotes
  UNION ALL
  SELECT b.page_id, r.entry_id, 'block:' || b.type
    FROM block_refs r JOIN blocks b ON b.id = r.block_id
  UNION ALL
  SELECT entry_id, composer_id, 'composer' FROM premieres
  UNION ALL
  SELECT entry_id, category_id, 'category' FROM premieres
  UNION ALL
  SELECT entry_id, producer_id, 'producer' FROM recordings WHERE producer_id IS NOT NULL;

CREATE VIEW incoming AS
  SELECT from_id, to_id, site FROM incoming_direct
  UNION ALL
  SELECT entry_id, composer_id, 'composer' FROM live_excerpts WHERE composer_id IS NOT NULL
  UNION ALL
  SELECT id, parent_id, 'parent' FROM entries WHERE parent_id IS NOT NULL;
