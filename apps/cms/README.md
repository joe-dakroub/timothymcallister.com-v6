# apps/cms — the editor

A [transclude](https://transclude.dev) app, dynamic, behind Cloudflare Access. It
edits the D1 database the site is built from.

```sh
npm run dev           # from the repository root → http://localhost:1960
npm test --workspace @tmc/cms
```

- `app/routes/collections/[name]/[id].html` — the editor for every collection,
  driven by the registry in `packages/content/schema.js`.
- `app/routes/pages/` — the page tree; `app/routes/media/` — the media library.
- `app/routes/api/` — the upload and delete endpoints the media controls use.
- `app/elements/` — the controls that upgrade the form: media picker and gallery,
  reference picker, block list, venue search, markdown editor.
- `app/lib/form.js` — the editor model, in both directions.
- `app/lib/access.js` — the Access guard, which fails closed.

In development the CMS writes to the local database, and with R2 credentials in
`.env` it reads the live media bucket — see the root [README](../../README.md).
