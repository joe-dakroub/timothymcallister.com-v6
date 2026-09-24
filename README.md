# timothymcallister.com

Personal website for classical saxophonist Timothy McAllister: the public site
and the CMS that edits it. Two apps built on [transclude](https://transclude.dev),
backed by one Cloudflare D1 database, and deployed as Cloudflare Workers.

- `SPEC.md` — design constraints and architecture.
- `docs/schema.md` — the content model (collections and fields), generated from
  the registry.
- `docs/deploy.md` — Cloudflare setup, staging and cutover.

---

## Built on transclude

[transclude](https://transclude.dev) is an HTML-first server framework. A page is
an `.html` file, the directory tree is the route table, and any fragment of a page
is a URL of its own. The same app runs on Node and on workerd, the runtime behind
Cloudflare Workers, and ships no client JavaScript by default.

- Documentation: [transclude.dev/docs](https://transclude.dev/docs)
- Source: [github.com/transclude-dev/transclude](https://github.com/transclude-dev/transclude)
- Package: [`@transclude/core`](https://www.npmjs.com/package/@transclude/core) (both apps are on 1.1.0)

Both apps have the same shape — `app/routes/` for pages and endpoints,
`app/elements/` for custom elements, `app/server.js` for middleware,
`transclude.config.js`, and a `worker.js` that runs the build output on Workers —
and use the framework differently.

**`apps/www` — the public site — is prerendered.** Every route is an `.html` page
whose `<script server>` loader reads the database, and `transclude-build` renders
every page to a file at build time
([production](https://transclude.dev/docs/production)). The catch-all route lists
the pages the build writes through its `paths()` export
([routing](https://transclude.dev/docs/routing)); `_layout.html` owns the title,
the canonical link and the hero for every page
([layouts](https://transclude.dev/docs/layouts)). The whole site is read from D1
in one snapshot per build, so a build is a few seconds and the deployed site is
files — no database on the request path.

**`apps/cms` — the editor — is dynamic.** Every page opts out of prerendering and
reads the database per request. An edit is a real `<form>` posted to the page's
own action, so saving works with JavaScript off
([forms](https://transclude.dev/docs/forms)). The richer controls — the media
picker, the reference picker, the block editor, the page tree — are light custom
elements that upgrade that markup rather than replace it
([elements](https://transclude.dev/docs/elements)). Partial updates, such as the
media gallery inside a picker or the markdown preview, fetch a fragment of a page
with `?fragment=` ([fragments](https://transclude.dev/docs/fragments)). The
Cloudflare Access check and the database bindings are middleware
([middleware](https://transclude.dev/docs/middleware)); uploads and deletes are
endpoints ([endpoints](https://transclude.dev/docs/endpoints)).

In development both run on Node, with Miniflare standing in for D1
([runtimes](https://transclude.dev/docs/runtimes)).

---

## Requirements

- **Node ≥ 22** — `transclude` requires it. Install via
  [nvm](https://github.com/nvm-sh/nvm), or `brew install node` on macOS.
- **The v5 repository beside this one**, at `../timothymcallister.com` — it holds
  the content tree the importer loads until cutover.
- **A Cloudflare account** with the D1 database `tmc-content`, the R2 bucket
  `timothymcallister-media`, an Access application for the CMS, and Workers Build.
  `npx wrangler login` before any `:remote` script.
- **A Google Maps browser key** and map id, for the performance map and the CMS
  venue search.

Node dependencies (`@transclude/core`, `wrangler`, `miniflare`, `marked`, …)
install with `npm install`.

---

## Local setup

```bash
git clone git@github.com:joe-dakroub/timothymcallister.com-v6.git
cd timothymcallister.com-v6
npm install
cp apps/cms/.env.example apps/cms/.env    # then fill in values (see below)
cp apps/www/.env.example apps/www/.env
npm run db:migrate                        # create the local database
npm run import                            # load ../timothymcallister.com/content into it
npm run verify                            # all three tiers of the round trip
```

### Environment variables

| Variable | App | Purpose |
| --- | --- | --- |
| `R2_PUBLIC_URL` | both | Public base URL of the media bucket. |
| `IMAGE_RESIZE_BASE` | both | Cloudflare Image Resizing on the media zone. |
| `MAPS_API_KEY` | www | Google Maps browser key for the performance map, read at build time. |
| `MAPS_MAP_ID` | both | The styled map id. |
| `MAPS_PLACES_API_KEY` | cms | Venue search on a performance (the same key). |
| `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | cms | The real media bucket over R2's S3 API in development. Without them the media library is empty. |
| `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `D1_DATABASE_ID` | www | Build from the deployed database instead of the local one — how Workers Build renders the site. |

Production values are wrangler vars, secrets and Workers Build variables, not
`.env` — `docs/deploy.md` has every table.

---

## Run locally

```bash
npm run dev           # CMS  → http://localhost:1960
npm run dev:www       # site → http://localhost:1961
npm run build:www     # prerender the site into apps/www/dist
```

Both apps read the one local database in `.wrangler/state`, so an edit in the
CMS is on the site's next build.

**The development CMS writes to that database** — reset it with
`npm run db:reset && npm run import` after a session. **And with R2 credentials in
`.env` it reads the live media bucket:** a delete there deletes a file the live
site uses.

Other scripts:

```bash
npm test                          # the shared packages
npm test --workspace @tmc/cms     # the CMS, against a copy of the database
npm run test:e2e --workspace @tmc/cms  # the CMS in Chrome: every editor, drag, dialog
npm test --workspace @tmc/www     # the built site
npm run check                     # type-check both apps
npm run verify:html               # the built site against the v5 build's public/
npm run docs:schema               # regenerate docs/schema.md from the registry
npm run db:sql -- "SELECT …"      # query the local database
```

---

## CMS

`apps/cms` is one Cloudflare Worker at `cms.timothymcallister.com`, behind
Cloudflare Access. The worker verifies the Access token itself and refuses every
request when it is not configured — it fails closed.

It edits all thirteen collections, the page tree, page blocks and the media
library. A reference is a foreign key, so renaming an entry is one column update,
and deleting one that something still points at is refused with the list of what
does.

Deploy: `npm run deploy:cms`. First-time setup is in `docs/deploy.md`.

---

## How deploys work

Content lives in D1, not in Git. A save in the CMS writes to the database and
then calls the Workers Build deploy hook; Workers Build rebuilds the site from the
database and deploys it, usually within a minute. A push to `main` rebuilds the
site the same way. The CMS is deployed by hand.

Both apps have a staging environment — `staging.timothymcallister.com` and
`cms-staging.timothymcallister.com` — for testing beside the live site. Backups
are D1 Time Travel.

`apps/*/dist/` is build output and is gitignored.

---

## Repo layout

```
SPEC.md                   ← architecture; read this first
docs/schema.md            ← content model, generated from the registry
docs/deploy.md            ← Cloudflare setup, staging and cutover

apps/www/                 ← the public site (prerendered)
  app/routes/             ← one .html page per template, and a catch-all
  app/styles/global.css   ← the site stylesheet
  app/public/             ← served as-is: scripts, fonts, images
  worker.js               ← serves the build output on Workers
apps/cms/                 ← the editor (dynamic, behind Access)
  app/routes/             ← pages, and endpoints as .js
  app/elements/           ← media picker, reference picker, block list, …
  app/lib/                ← the editor model, media, the Access guard
  app/server.js           ← middleware: bindings and the guard

packages/content/         ← the schema registry, queries and save path both apps share
packages/importer/        ← loads the v5 content tree and verifies the round trip
migrations/               ← the D1 schema
scripts/                  ← test database, reset, the production data load, docs
```
