# apps/www — the public site

A [transclude](https://transclude.dev) app, prerendered: every page is written to
`dist/static/` at build time from the D1 database, and `worker.js` serves the
files on Cloudflare Workers.

```sh
npm run dev:www       # from the repository root → http://localhost:1961
npm run build:www     # prerender into dist/
```

- `app/routes/` — a page per template, and `[...path].html` for the rest, whose
  `paths()` lists every page the build writes.
- `app/routes/_layout.html` — the title, canonical link, hero and menu for every
  page.
- `app/lib/pages.js` — which page a URL is. A template with a route of its own
  must be listed in `owns()`.
- `app/styles/global.css` — v5's `site.css`, then a marked v6 section.
- `app/client/` — the browser scripts, among them the audio player every page
  with live excerpts loads. A page imports them from its `<script>` block with a
  root-relative path (`import "/app/client/site.js"`), so the build minifies
  them, names them by hash and serves them with a one-year cache. Only
  `view-transitions-fix.js` stays in `app/public/js/`: it must be a classic
  script in `<head>`.

Architecture and the URL contract are in [SPEC.md](../../SPEC.md).
