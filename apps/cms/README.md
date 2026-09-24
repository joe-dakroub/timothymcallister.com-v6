# apps/cms — the editor

A [transclude](https://transclude.dev) app, dynamic, behind Cloudflare Access. It
edits the D1 database the site is built from.

```sh
npm run dev           # from the repository root → http://localhost:1960
npm test --workspace @tmc/cms
npm run test:e2e --workspace @tmc/cms
```

`test` posts forms at the handlers. `test:e2e` drives the CMS in the installed
Chrome, the way an editor does: create, read back, rename and delete in all
thirteen collections; every block type, the ⋯ menu from mouse and keyboard, and
drag by the grip; the page tree's reorder, nesting and collapse; the media
library, the asset page and a field's gallery, upload and drop; the reference
picker by mouse and by touch; and every screen loading with no error. It runs
against a fresh copy of the database in `.tmc-e2e-state` and Miniflare's empty
local bucket — the server starts with no `.env`, so nothing reaches the live
media. Port 1991 must be free.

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
