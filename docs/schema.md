# Content schema

Generated from `packages/content/schema.js` by `npm run docs:schema`. Edit the
registry, not this file.

Every entry is one row in `entries`: its slug, title, date, body, published flag,
parent and order. A collection with fields of its own adds a detail table keyed by
`entry_id`. A reference to another entry is a foreign key into `entries(id)` —
nothing stores a slug except the entry itself, so a rename is one column update and
a delete that would leave a reference dangling is refused. `incoming` is a view
listing everything that points at an entry.

`File keys` is the order the importer and the export write a content file in, which
is what the round trip checks. `Editor order` is the order the CMS shows the fields
in, where it differs.

## Collections

### `pages`

- Files: `content/pages/` — `{slug}`, `.md` or `.yaml`
- Detail table: `pages`
- File keys: `title`, `template`, `parent`, `order`, `icon`, `link_url`, `in_menu`, `menu_title`, `background_color`, `hero_image`, `optional_content`, `published`
- Editor order: `title`, `menu_title`, `link_url`, `hero_image.image`, `hero_image.quotes`, `background_color`, `body`
- List columns: none (the page tree); sorted by `title`
- Searchable: `title`, `menu_title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `template` | `pages.template` | text |  |  |
| `parent` | `entries.parent_id` | text |  | references `pages` |
| `order` | `entries.sort_order` | int |  |  |
| `icon` | `pages.icon` | text | Icon (SVG) |  |
| `link_url` | `pages.link_url` | text | External URL | placeholder “https://… (leave blank for a normal page)” |
| `in_menu` | `pages.in_menu` | bool | Show in menu |  |
| `menu_title` | `pages.menu_title` | text | Menu title (optional) | placeholder “Defaults to Title — use for stylized labels like 'John ADAMS'” |
| `background_color` | `pages.background_color` | text |  | placeholder “#0a0a0b — sample from the hero above” |
| `hero_image.image` | `pages.hero_image` | text | Hero image |  |
| `hero_image.position` | `pages.hero_position` | text |  |  |
| `hero_image.quotes` | `page_hero_quotes` | text | Hero quotes | references `quotes`; list in `page_hero_quotes` |
| `optional_content` | `blocks` | text | Page blocks | list in `blocks` |
| `published` | `entries.published` | published |  |  |

### `performances`

- Files: `content/performances/` — `YYYY-MM-DD-{slug}`, `.md` or `.yaml`
- Detail table: `performances`
- File keys: `title`, `location`, `latitude`, `longitude`, `event_url`, `ticket_url`, `date`, `published`
- Editor order: `title`, `date`, `venue`, `event_url`, `ticket_url`, `body`
- List columns: `date`, `title`, `location`, `published`; sorted by `date-desc`
- Searchable: `title`, `location`
- Body: Description (markdown)

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required; placeholder “e.g. Soloist with the Chicago Symphony Orchestra” |
| `location` | `performances.location` | text | Venue / Location | placeholder “Start typing — Google Places will help” |
| `latitude` | `performances.latitude` | real |  |  |
| `longitude` | `performances.longitude` | real |  |  |
| `event_url` | `performances.event_url` | text | Event URL |  |
| `ticket_url` | `performances.ticket_url` | text | Ticket URL |  |
| `date` | `entries.date` | text |  | required |
| `published` | `entries.published` | published |  |  |

### `recordings`

- Files: `content/recordings/` — `YYYY-MM-DD-{slug}`, `.md` or `.yaml`
- Detail table: `recordings`
- File keys: `title`, `date`, `producer`, `media`, `published`
- Editor order: `title`, `date`, `body`, `media.album_artwork`, `media.album_audio_sample`, `producer.producer`, `producer.catalog_number`, `producer.url`
- List columns: `date`, `title`, `published`; sorted by `date-desc`
- Searchable: `title`, `producer.catalog_number`
- Body: Description (markdown)

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `date` | `entries.date` | text | Release date | required |
| `producer.producer` | `recordings.producer_id` | text | Producer | references `producers` |
| `producer.catalog_number` | `recordings.catalog_number` | text | Catalog number |  |
| `producer.url` | `recordings.producer_url` | text | Producer URL |  |
| `media.album_artwork` | `recordings.album_artwork` | text | Album artwork |  |
| `media.album_audio_sample` | `recordings.album_audio_sample` | text | Audio sample |  |
| `published` | `entries.published` | published |  |  |

### `news`

- Files: `content/news/` — `YYYY-MM-DD-{slug}`, `.md`
- Detail table: none
- File keys: `title`, `date`, `published`
- List columns: `date`, `title`, `published`; sorted by `date-desc`
- Searchable: `title`
- Body: Content (markdown)

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `date` | `entries.date` | text |  | required |
| `published` | `entries.published` | published |  |  |

### `premieres`

- Files: `content/premieres/` — `YYYY-MM-DD-{slug}`, `.yaml`
- Detail table: `premieres`
- File keys: `title`, `date`, `composer`, `category`, `published`
- List columns: `date`, `title`, `composer`, `published`; sorted by `date-desc`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `date` | `entries.date` | text |  | required |
| `composer` | `premieres.composer_id` | text |  | references `composers-performers` |
| `category` | `premieres.category_id` | text |  | references `premiere-categories` |
| `published` | `entries.published` | published |  |  |

### `quotes`

- Files: `content/quotes/` — `YYYY-MM-DD-{slug}`, `.md`
- Detail table: `quotes`
- File keys: `title`, `date`, `source`, `published`
- List columns: `date`, `title`, `source`, `published`; sorted by `date-desc`
- Searchable: `title`, `source`
- Body: Quote (markdown)

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text | Title / Citation | required; placeholder “e.g. Anne Midgette” |
| `date` | `entries.date` | text |  | required |
| `source` | `quotes.source` | text |  | placeholder “Publication, date (HTML ok: <i>FANFARE</i>, etc.)” |
| `published` | `entries.published` | published |  |  |

### `composers-performers`

- Files: `content/composers-performers/` — `{slug}`, `.yaml`
- Detail table: `composers_performers`
- File keys: `title`, `image`, `biography`, `published`
- List columns: `title`, `published`; sorted by `title`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text | Name | required |
| `image` | `composers_performers.image` | text |  |  |
| `biography` | `composers_performers.biography` | text | Biography (markdown) |  |
| `published` | `entries.published` | published |  |  |

### `links`

- Files: `content/links/` — `{slug}`, `.yaml`
- Detail table: `links`
- File keys: `title`, `link_url`, `source`, `month_year`, `url`, `date`, `published`
- List columns: `title`, `source`, `month_year`, `published`; sorted by `title`
- Searchable: `title`, `source`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `link_url` | `links.link_url` | text | URL |  |
| `source` | `links.source` | text |  | placeholder “e.g. Sydney Morning Herald” |
| `month_year` | `links.month_year` | text | Month / Year | placeholder “e.g. June 2023” |
| `url` | `links.legacy_url` | text | URL (legacy) |  |
| `date` | `links.legacy_date` | text | Date (legacy) |  |
| `published` | `entries.published` | published |  |  |

### `premiere-categories`

- Files: `content/premiere-categories/` — `{slug}`, `.yaml`
- Detail table: `premiere_categories`
- File keys: `title`, `icon`, `published`
- List columns: `title`, `published`; sorted by `title`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `icon` | `premiere_categories.icon` | text | Icon (SVG) |  |
| `published` | `entries.published` | published |  |  |

### `producers`

- Files: `content/producers/` — `{slug}`, `.yaml`
- Detail table: none
- File keys: `title`, `published`
- List columns: `title`, `published`; sorted by `title`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text | Name | required |
| `published` | `entries.published` | published |  |  |

### `live-excerpts`

- Files: `content/live-excerpts/` — `{slug}`, `.yaml`
- Detail table: `live_excerpts`
- File keys: `title`, `composer`, `audio_sample`, `published`
- List columns: `title`, `composer`, `published`; sorted by `title`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `composer` | `live_excerpts.composer_id` | text |  | references `composers-performers` |
| `audio_sample` | `live_excerpts.audio_sample` | text | Audio sample |  |
| `published` | `entries.published` | published |  |  |

### `contacts`

- Files: `content/contacts/` — `{slug}`, `.yaml`
- Detail table: `contacts`
- File keys: `title`, `name`, `position`, `organization`, `unit`, `address_1`, `address_2`, `city`, `state`, `zip_code`, `email`, `image`, `published`
- Editor order: `title`, `name`, `email`, `address_1`, `address_2`, `city`, `state`, `zip_code`, `image`
- List columns: `title`, `name`, `email`, `published`; sorted by `title`
- Searchable: `title`, `name`, `organization`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text | Role / Title | required; placeholder “e.g. Booking Manager” |
| `name` | `contacts.name` | text |  |  |
| `position` | `contacts.position` | text |  |  |
| `organization` | `contacts.organization` | text |  |  |
| `unit` | `contacts.unit` | text |  |  |
| `address_1` | `contacts.address_1` | text | Address line 1 |  |
| `address_2` | `contacts.address_2` | text | Address line 2 |  |
| `city` | `contacts.city` | text |  |  |
| `state` | `contacts.state` | text |  |  |
| `zip_code` | `contacts.zip_code` | text | ZIP |  |
| `email` | `contacts.email` | text |  |  |
| `image` | `contacts.image` | text | Logo |  |
| `published` | `entries.published` | published |  |  |

### `social-links`

- Files: `content/social-links/` — `{slug}`, `.yaml`
- Detail table: `social_links`
- File keys: `title`, `url`, `icon`, `order`, `published`
- List columns: `title`, `url`, `published`; sorted by `title`
- Searchable: `title`

| Field | Stored in | Kind | Label | Notes |
| --- | --- | --- | --- | --- |
| `title` | `entries.title` | text |  | required |
| `url` | `social_links.url` | text | URL | required; placeholder “https://…” |
| `icon` | `social_links.icon` | text | Icon |  |
| `order` | `entries.sort_order` | int |  | placeholder “0” |
| `published` | `entries.published` | published |  |  |

## Page blocks

A page's `optional_content` is an ordered list of blocks in `blocks`, keyed by
`page_id` and `position`. A block's references are rows in `block_refs`, its files
rows in `block_files` and its photos rows in `block_photos`.

| Type | Label | Fields | References | Rows |
| --- | --- | --- | --- | --- |
| `content` |  | `content` |  |  |
| `quotes` |  |  | `quotes` → `quotes`, with a pull flag |  |
| `video` |  | `src` (Source (embed URL)) |  |  |
| `live_excerpts` |  | `image` | `audio_samples` → `live-excerpts` |  |
| `news` |  |  | `selected_news_items` → `news` |  |
| `recordings` |  |  | `recordings` → `recordings` |  |
| `external_links` |  |  | `links` → `links` |  |
| `composer_performer_biographies` | Composer bios |  | `composers_performers` → `composers-performers` |  |
| `photo_downloads` |  |  |  | `photos` in `block_photos` |
| `file_downloads` |  |  |  | `files` in `block_files` |
