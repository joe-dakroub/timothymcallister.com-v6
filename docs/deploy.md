# Deploying

Two workers, one database. The CMS writes; the site is rendered from what it
wrote and deployed as files.

## Staging

Both workers have an `env.staging` beside production, on hostnames of their own,
so the new stack can run next to the live site without touching it:

| | Production | Staging |
| --- | --- | --- |
| Site | `tmc-www` — `timothymcallister.com`, `www.` | `tmc-www-staging` — `staging.timothymcallister.com` |
| CMS | `tmc-cms` — `cms.timothymcallister.com` | `tmc-cms-staging` — `cms-staging.timothymcallister.com` |

Staging reads and writes the same D1 database and the same R2 bucket as
production will, because until cutover nothing live uses either — the old site
and CMS run from the old repository. Two things follow from sharing:

- **Media is shared with the live site.** The bucket behind
  `media.timothymcallister.com` is the old site's too. An upload is harmless; a
  delete removes a file the live site may still show. Do not delete media on
  staging.
- **The staging site answers `X-Robots-Tag: noindex, nofollow`** (`NOINDEX` in
  `env.staging`), so a search engine that finds it does not index the site twice.

Deploy either by hand with `--env staging`:

```sh
npx wrangler deploy --config apps/cms/wrangler.json --env staging
npx wrangler deploy --config apps/www/wrangler.json --env staging
```

The staging CMS needs the same secrets as production, set with `--env staging`,
and its hostname added to the CMS Access application (the same application, so
the same `POLICY_AUD`). Until both are set every request is refused — the guard
fails closed. Its `DEPLOY_HOOK` is the staging site's Workers Build hook.

The Maps key is restricted by referrer: add `staging.timothymcallister.com/*`
and `cms-staging.timothymcallister.com/*` in Google Cloud, or both maps stay blank.

## Cloudflare Workers Build — the site

Connected to this repository, watching `main`.

| Setting | Value |
| --- | --- |
| Build command | `npm install && npm run build --workspace @tmc/www` |
| Deploy command | `npx wrangler deploy --config apps/www/wrangler.json` |
| Root directory | `/` |

Until cutover it is connected to `tmc-www-staging` instead, with
`--env staging` on the end of the deploy command. Workers Build refuses a
deploy whose worker name does not match the connected worker, which is what
keeps a push to `main` from ever reaching the live hostnames by accident.

Build variables — the first three are what make the build read the *deployed*
database rather than a local one that does not exist in CI:

| Name | Value |
| --- | --- |
| `CF_ACCOUNT_ID` | `64b9fd51252c336e06c0ec8b38f4e6f2` |
| `CF_API_TOKEN` | account token, `D1:Read`. **Secret.** |
| `D1_DATABASE_ID` | `07d459dc-b2ca-44f0-8f7f-17bb8844d8ba` |
| `R2_PUBLIC_URL` | `https://media.timothymcallister.com` |
| `IMAGE_RESIZE_BASE` | `https://media.timothymcallister.com/cdn-cgi/image` |
| `MAPS_API_KEY` | the browser key for the performance map |
| `MAPS_MAP_ID` | the styled map id |

Without the first three the build falls through to Miniflare, finds no sqlite
file, and renders a site with no content — successfully. Set them.

`TMC_RELEASE_DB=1` is already in the app's own build script. It is what lets the
build process exit: Miniflare runs workerd as a child and would otherwise hold
CI open until it timed out.

## The CMS

Deployed by hand — it has no reason to redeploy when content changes.

```sh
npm run deploy --workspace @tmc/cms
```

Secrets (`npx wrangler secret put NAME --config apps/cms/wrangler.json`):

| Name | What it is |
| --- | --- |
| `POLICY_AUD` | the Access application's audience tag |
| `MAPS_PLACES_API_KEY` | venue search |
| `MAPS_MAP_ID` | the styled map id |
| `DEPLOY_HOOK` | the Workers Build deploy hook, so a save rebuilds the site |
| `COOKIE_SECRET` | signs cookies; nothing uses one yet |

The CMS also rebuilds the site every night: a cron trigger in `wrangler.json`
(`5 5 * * *`, after midnight in Detroit in summer and winter) calls the same
`DEPLOY_HOOK` a save does. The site is files, and a concert is tagged
"upcoming" by the build that wrote it — without a nightly build a past concert
keeps the tag until someone next saves.

`TEAM_DOMAIN` is a plain var in `wrangler.json`. Both it and `POLICY_AUD` must be
present or every request is answered with a 500 — the guard fails closed, because
the version this replaces trusted an unverified header.

`workers_dev` is `false`. Access is bound to the custom domain, so a
`*.workers.dev` hostname would be a way past it.

**One path bypasses Access: `POST /reports`.** The CMS sends a report-only
script policy, and browsers send its violation reports with no credentials, so
Access refuses them at the edge unless the path is exempt. In Zero Trust →
Access → Applications, add an application for `cms.timothymcallister.com/reports`
(and `cms-staging.timothymcallister.com/reports`) with a single **Bypass** policy
for Everyone. The worker lets that one path through its own guard too; it only
writes a log line. Once the reports show nothing the CMS needs, the
`Content-Security-Policy-Report-Only` header in `apps/cms/app/server.js` can
become `Content-Security-Policy`.

## Migrations

```sh
npm run db:migrate           # local
npm run db:migrate:remote    # deployed
```

Apply remote before deploying anything that depends on a new column.

## Cutover

The old workers are `timothymcallister-v5` (the site) and `timothymcallister-cms`.
They hold the production hostnames until the new ones are deployed onto them, and
they stay deployed afterwards — moving a custom domain back is the rollback.

Before the day: `npm test`, `npm test --workspace @tmc/cms`,
`npm run test:e2e --workspace @tmc/cms` and `npm test --workspace @tmc/www`, all
green.

1. Freeze the old CMS: no saves after this point, or they are lost.
2. Pull the old repository, then `npm run db:reset && npm run import` and
   `npm run verify` — all three tiers green against local.
3. Empty the deployed database, `npm run db:reset:remote`, then load it from the
   verified local one (see *Loading the deployed database*) and check the counts
   against local. The reset matters: staging has been writing to that database,
   and a load on top of it fails on the first id already there.
4. `npm run deploy:cms` — `cms.timothymcallister.com` moves to `tmc-cms`. Run
   from a terminal, wrangler asks before it takes a hostname from another
   worker ("used as a domain for timothymcallister-cms"): answer yes. Then set
   the production secrets if they are not set yet.
5. Reconnect Workers Build to `tmc-www` with the production deploy command, and
   run a build — `timothymcallister.com` and `www.` move to `tmc-www`. In a build
   there is no terminal, so wrangler moves them without asking.
6. Point the CMS's `DEPLOY_HOOK` at the production build's hook, and save any
   entry to see a build start.

## Loading the deployed database

`wrangler d1 export` refuses a database with a virtual table in it, so the load
is a dump of the verified local database's rows, written parents first, and run
with `wrangler d1 execute --remote --file`. The FTS triggers fill the search
index as the rows go in. `scripts/dump-rows.js` writes the file; its header has the
commands.

The old repository stays as the content backup for one release cycle. Nothing
reads it after cutover.
