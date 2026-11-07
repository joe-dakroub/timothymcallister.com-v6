# Deploying

Two workers, one database. The CMS writes; the site is rendered from what it
wrote and deployed as files.

## Staging

Both workers have an `env.staging` beside production, on hostnames of their own,
so the new stack can run next to the live site without touching it:

| | Production | Staging |
| --- | --- | --- |
| Site | `tmc-www` — `timothymcallister.com` | `tmc-www-staging` — `staging.timothymcallister.com` |
| CMS | `tmc-cms` — `cms.timothymcallister.com` | `tmc-cms-staging` — `cms-staging.timothymcallister.com` |

**`www.` is not the site's.** It is a proxied CNAME to the apex, and a zone
redirect rule ("Redirect from WWW to root") answers it with a 301 before any
worker runs. A custom domain for it on `tmc-www` would collide with that record
on deploy, and would serve the site on two hosts if it did not. Leave both as
they are.

**Staging is the `staging` branch.** A push to it builds the staging site, so a
change can be shown on `staging.timothymcallister.com` before it goes to `main`:

```sh
git push origin my-change:staging   # show a change on staging
git push origin main:staging        # put staging back to what is live
```

`--force` is fine on `staging`; nothing is built on top of it. The
`tmc-www-staging` trigger's production branch is `staging`, and so is the branch
of its deploy hook, which the staging CMS calls on a save and every night.

### Shipping a change through staging

`main` is the live site: a push to it builds `timothymcallister.com`. Do not
commit to `main` work that is waiting for approval. Use a branch.

1. **Branch from `main`** and do the work there. Before you push it anywhere,
   run what CI does not: `npm run check`, `npm test`, `npm test --workspace
   @tmc/cms`, `npm test --workspace @tmc/www`, and for a CMS change
   `npm run test:e2e --workspace @tmc/cms`.
2. **Look at staging before you overwrite it.** Someone may be showing it.

   ```sh
   git fetch origin
   git log --oneline origin/main..origin/staging
   ```

   No output means staging is the same as `main`, and you can use it. A list of
   commits that are not yours means it is in use: ask before you push. To show
   two changes at once, merge both into one branch and push that branch.
3. **Push the branch to staging.**

   ```sh
   git push --force origin my-change:staging
   ```

   Workers Build builds the staging **site** in a few minutes. It does not build
   the CMS. If the change touches `apps/cms` (or `packages/content` in a way the
   CMS uses), deploy the staging CMS by hand:

   ```sh
   npm run build --workspace @tmc/cms
   npx wrangler deploy --config apps/cms/wrangler.json --env staging
   ```

   If the change needs a migration, apply it to the staging database
   (`npm run db:staging:migrate`). It goes to the live database
   (`npm run db:migrate:remote`) after the merge, before the push to `main`
   builds the live site — ask before you run that one.
4. **Check it** on `staging.timothymcallister.com` (and `cms-staging.` for a CMS
   change). Then send the link for approval.
5. **When it is approved, merge it to `main` and push.** Use a fast-forward
   merge, so `main` gets the same commits that staging showed:

   ```sh
   git checkout main
   git pull --ff-only
   git rebase main my-change        # only if main moved
   git merge --ff-only my-change
   git push origin main
   ```

   The push builds the live site. A CMS change also needs
   `npm run deploy:cms`.
6. **Put staging back to `main`**, so the next person finds it free:

   ```sh
   git push --force origin main:staging
   ```

   If you deployed the staging CMS from the branch, deploy it again from `main`
   (the two commands in step 3). Then delete the branch, local and remote.

If the change is not approved, do step 6 and keep or delete the branch. Nothing
went to `main`, so the live site did not change.

Staging has **its own D1 database**, `tmc-content-staging`
(`9969021f-b509-43a5-ab5e-a1c0c3a4c2f0`), filled from a copy of the live one.
A save on `cms-staging` changes staging alone, so content that only new code
can show — a news entry with a video, before the code that draws it is live —
can be tried there. It has two consequences:

- **Staging falls behind.** What is edited in the live CMS reaches staging only
  when it is copied again. `npm run db:staging:refresh` empties staging and
  fills it from live (`scripts/live-rows.js`, which only reads live). It
  replaces anything saved on staging, so look before you run it.
- **Media is still shared with the live site**: one R2 bucket. An upload is
  harmless; a delete removes a file the live site may show. Do not delete media
  on staging.

Two things choose the staging database, and both must name it: `env.staging`
in each `wrangler.json` (the staging CMS, and the staging site's worker), and
the `D1_DATABASE_ID` build variable on the `tmc-www-staging` trigger, which is
what the staging site's build reads its content from.

The staging site answers `X-Robots-Tag: noindex, nofollow` (`NOINDEX` in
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

`tmc-www` watches `main`, and `tmc-www-staging` watches `staging` with
`--env staging` on the end of its deploy command. Workers Build refuses a deploy
whose worker name does not match the connected worker, so neither trigger can
deploy onto the other's hostname.

Build variables — the first three are what make the build read the *deployed*
database rather than a local one that does not exist in CI:

| Name | Value |
| --- | --- |
| `CF_ACCOUNT_ID` | `64b9fd51252c336e06c0ec8b38f4e6f2` |
| `CF_API_TOKEN` | account token, `D1:Read`. **Secret.** |
| `D1_DATABASE_ID` | `07d459dc-b2ca-44f0-8f7f-17bb8844d8ba` on `tmc-www`; `9969021f-b509-43a5-ab5e-a1c0c3a4c2f0` (`tmc-content-staging`) on `tmc-www-staging` |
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

**Done on 6 November 2026.** What follows is the record of how.

The old workers were `timothymcallister-v5` (the site) and `timothymcallister-cms`.
They held the production hostnames until the new ones were deployed onto them,
and stayed deployed for the day so that moving a custom domain back was the
rollback. Both were deleted once the old repository was archived. A bad deploy
now rolls back to an earlier version of `tmc-www` or `tmc-cms`
(`npx wrangler rollback --name <worker>`), and content to an earlier point with
D1 Time Travel.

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
   worker ("used as a domain for timothymcallister-cms"): answer yes. The
   secrets are already on the worker (see *Creating the workers before the
   day*), so it answers with the editor rather than a 500.
5. Point the `tmc-www` trigger at `main` (`cf builds triggers update
   d8f8dddb-321d-4852-8852-e3adeaa58d4b --branch-includes main`) and start a
   build — `timothymcallister.com` moves to `tmc-www`. In a build there is no
   terminal, so wrangler moves it without asking.
6. Save any entry in the CMS to see the deploy hook start a build.
7. Raise the minimum TLS version to 1.2. Both answer 1.0 and 1.1 today, and
   they are two settings: the zone's covers every host but one, and the media
   bucket's custom domain carries its own.

   ```sh
   cf zones settings edit min_tls_version --body '{"value":"1.2"}' -z 1d3b99c8fa7db8830032b91681a31eea
   npx wrangler r2 bucket domain update timothymcallister-media --domain media.timothymcallister.com --min-tls 1.2
   ```

   `curl --tlsv1.1 --tls-max 1.1 https://<host>/` should then fail on the apex,
   `www.` and `media.`.

## Creating the workers before the day

`tmc-www` and `tmc-cms` do not exist until something deploys them, and the first
real deploy of each takes its hostname from the old worker. Two things need the
worker earlier than that: a secret is set on a worker, and a Workers Build
trigger is keyed on the worker's *tag*, not its name. So each is created first as
a stub on no hostname — a one-line worker and this config:

```json
{ "name": "tmc-www", "main": "index.js", "compatibility_date": "2026-01-01", "workers_dev": false }
```

`npx wrangler deploy --config <stub>/wrangler.json` answers "No targets
deployed". The worker serves nothing, workers.dev and preview URLs are off, and
the first real deploy replaces its code. `workers_dev: false` is the part that
matters: with no routes, wrangler turns workers.dev on by default. Nothing
shorter works — `wrangler versions upload` refuses a worker that does not exist
yet ("run the `deploy` command first"), and `cf` has no command that creates an
empty one.

With the stubs deployed:

- **`tmc-cms`**: set the four secrets on it (`wrangler secret put`, or `cf
  workers secrets bulk`).
- **`tmc-www`**: `cf builds triggers create` with the staging trigger's
  repository connection and build token — `cf builds triggers list
  --external-script-id <staging tag>` shows both — the production deploy
  command, and a branch nothing pushes to. Then set the build variables (`cf
  builds triggers environment-variables upsert`) and create the deploy hook
  (`cf builds deploy-hooks create`, branch `main`); its URL is the CMS's
  `DEPLOY_HOOK`.

**A trigger on `tmc-www` watching `main` is a live deploy on the next push.** The
name check in *Cloudflare Workers Build* stops protecting anything once the
production worker exists and is connected, which is why the trigger watches
another branch until step 5. Do not call the deploy hook before the day either:
it builds `main` with the production deploy command.

## Loading the deployed database

`wrangler d1 export` refuses a database with a virtual table in it, so the load
is a dump of the verified local database's rows, written parents first, and run
with `wrangler d1 execute --remote --file`. The FTS triggers fill the search
index as the rows go in. `scripts/dump-rows.js` writes the file; its header has the
commands.

The old repository is archived on GitHub, read-only. Nothing reads it.
