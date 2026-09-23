# Timothy McAllister Site — Build Spec

The reference for how this codebase is wired together. The public site is
prerendered from a D1 database at build time and served as files by a Cloudflare
Worker; the CMS is a second Worker that edits the same database and uploads media
to R2. Both are [transclude](https://transclude.dev) apps.

> Read [README.md](./README.md) for setup, this file for the architecture, then
> [docs/schema.md](./docs/schema.md) for the content model.

---

## Core philosophy

- **HTML is the product.** A page is an `.html` file; the markup a browser gets is
  the markup in the repository, rendered on the server. Client JavaScript is an
  upgrade, not a requirement — the CMS edits with forms that submit on their own.
- **One database, one model.** Every collection, field and reference is declared
  once, in `packages/content/schema.js`. The importer, the export, the CMS's save
  path and the site's queries all read that registry, so there is no second copy
  to drift.
- **References are foreign keys.** Nothing stores another entry's slug. A rename
  is one column update; a delete that would leave a reference dangling is refused.
- **Parity with v5.** The site carries every word, link and image the v5 build
  did, at the same URLs, and the CMS keeps the v5 admin's features and stylesheet.
  Differences are deliberate and recorded.
- **One ship target.** Cloudflare: Workers, D1, R2, Access, Workers Build.

---

## Stack

| Layer            | Technology                                              |
|------------------|---------------------------------------------------------|
| Framework        | [transclude](https://transclude.dev) 1.1 (`@transclude/core`) |
| Frontend         | HTML, CSS, ES modules; light custom elements in the CMS |
| Stylesheets      | v5's `site.css` and the v5 admin's `_base.css`, each with a marked v6 section |
| Runtime          | Node ≥ 22 in development; workerd on Cloudflare Workers |
| Content storage  | Cloudflare D1 (`tmc-content`), full-text search with FTS5 |
| Media storage    | Cloudflare R2 (`timothymcallister-media`), served from `media.timothymcallister.com` |
| Images           | Cloudflare Image Resizing on the media zone             |
| CMS auth         | Cloudflare Access, verified in the Worker               |
| CI               | Cloudflare Workers Build                                |
| Maps             | Google Maps JS API                                      |

---

## Repo layout

See the [README](./README.md#repo-layout). The workspace is two apps and two
packages:

- `apps/www` — the public site. Prerendered.
- `apps/cms` — the editor. Dynamic, behind Access.
- `packages/content` — the registry, the row mapping (`toRows` and `fromRows`,
  which are inverses), the queries, the save path and the database adapters.
- `packages/importer` — loads the v5 content tree into D1 and verifies it.

---

## Build pipeline

`npm run build:www` runs `transclude-build` for the site:

1. **Snapshot.** The first loader to run reads the whole site from D1 —
   seventeen queries — and every loader after it reads that snapshot. The build
   renders pages eight at a time, and without it that would be hundreds of round
   trips.
2. **Routes.** Each template with a page of its own is a route file
   (`performances.html`, `recordings.html`, …); every other page is the catch-all,
   whose `paths()` export lists the URLs to write.
3. **Render.** Every page is written to `dist/static/<url>/index.html`, with the
   stylesheet hashed and compressed and the icons compiled into one sprite.
4. **Sitemap.** Every page, at its published URL with the trailing slash.

Where the database comes from depends on the environment: Miniflare over the
local file in development, and D1's REST API in Workers Build, when
`CF_ACCOUNT_ID`, `CF_API_TOKEN` and `D1_DATABASE_ID` are set. The build exits on
its own once the snapshot is read.

---

## Routes and templates

A route is an `.html` file with a `<script server>` loader and plain markup with
`${…}` interpolation; `each`, `if` and `else` are attributes. `_layout.html` wraps
every page: it resolves which page a URL is, and so owns the `<title>` (with the
site-name suffix), the canonical link, the hero and the `<body>` attributes.

Content fields that hold Markdown are rendered with `marked`, after a
smartypants pass on the source, so apostrophes curl but markup does not.

---

## CSS

- **Site:** `apps/www/app/styles/global.css` is v5's `static/css/site.css` byte
  for byte, followed by one marked `v6` section — a `display: contents` wrapper
  for a pull quote and its grid, the breaking of long performance titles, and the
  pinned menu button.
- **CMS:** `apps/cms/app/styles/global.css` is the v5 admin's `_base.css`, with
  one added input rule and a marked `v6` section for markup this version emits and
  v5 did not.

A page that looks wrong is usually markup that no longer matches what the ported
rules select, not a rule that needs adding.

---

## Content model

See [docs/schema.md](./docs/schema.md). In short: every entry is a row in
`entries`; a collection with fields of its own adds a detail table; lists — hero
quotes, page blocks, a block's references, files and photos — are child tables in
order; `incoming` is a view of everything that points at an entry; and
`entries.search_doc` feeds the FTS5 index through triggers.

`entries.extra` keeps any key a v5 file carried that the model does not name, so
the import loses nothing.

---

## Assets

Media is in R2 and addressed by key (`hero-images/photo.jpg`). The site asks for
resized images through Image Resizing on the media zone, using each asset's focal
point from the `assets` table. The CMS uploads to R2 under a random key in the
field's folder, and refuses a delete while any of the twelve media-bearing columns
still names the file.

---

## CMS

One Worker. Every page reads the database per request; every edit is a form
posted to the page's own action, and a save calls the Workers Build deploy hook so
the site rebuilds. The editor for all thirteen collections is one route, driven
by the registry. Custom elements upgrade the markup where a plain control is not
enough: the media picker and gallery, the reference picker, the block list, the
page tree, the venue search and map, and the markdown editor.

The Access guard is middleware. It verifies the `Cf-Access-Jwt-Assertion` token
against the team's certificates and the application's audience tag, and fails
closed when either is missing.

---

## Deployment

See [docs/deploy.md](./docs/deploy.md). Workers Build watches `main` and deploys
the site; the CMS is deployed by hand. Each app has a staging environment on its
own hostname for testing beside the live site.

---

## URL contract

Every URL the v5 site published exists here at the identical path, with the
trailing slash. `trailingSlash: 'ignore'` answers `/biography` as well as
`/biography/` rather than redirecting either. The canonical link and the sitemap
give the slashed form.

`npm run verify:html` compares the built site with the v5 build's `public/`, page
by page — visible words, links and image keys, not bytes — and
`npm run verify` checks the database against the v5 content tree in three tiers.
