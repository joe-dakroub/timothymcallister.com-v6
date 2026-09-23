// The Cloudflare entry. Everything it imports belongs to this app: its build
// output and its config. What a worker does differently from Node lives in
// `@transclude/core/worker`.
//
// Note what is *not* here: the `hold(env)` call. It is in `app/server.js`, which
// is inside the bundle this file imports. Calling it here would write to a second
// copy of the module and every loader would read the empty one.

import { createApp } from '@transclude/core/app';
import { bytesFrom, fileHandler, hash, pageEntry } from '@transclude/core/worker';
import { assets, errorPage, notFound, precache, publicFiles, statics } from './dist/server/assets.js';
import { endpoints, middleware, pages } from './dist/server/entry.js';
import manifestText from './dist/routes.json';
import config from './transclude.config.js';

// There is no JSON module type in Workers, so `wrangler.json` brings the manifest
// in as Text and it is parsed here. Importing it as an object gives a route table
// of `undefined` and a site of 404s that reads exactly like a routing bug.
const manifest = JSON.parse(/** @type {any} */ (manifestText));

/** Built on the first request, because that is when `env` exists. */
let app = null;

function appFor(env) {
  app ??= createApp({
    config: { ...config, cookieSecret: env.COOKIE_SECRET ?? config.cookieSecret },
    manifest,
    pages,
    endpoints,
    middleware,
    statics: bytesFrom(statics),
    assets: bytesFrom(assets),
    publicFiles: fileHandler(publicFiles),
    notFound: pageEntry(notFound),
    errorPage: pageEntry(errorPage),
    hash,
    compress: null, // the edge compresses
    precache,
  });
  return app;
}

export default {
  fetch: (request, env, ctx) => appFor(env).fetch(request, env, ctx),

  // The nightly rebuild. The site is files, and a concert is "upcoming" in the
  // file written before it happened — so without a build after each midnight a
  // past concert keeps its tag until someone next saves. The cron in
  // `wrangler.json` fires at 05:05 UTC, after midnight in Detroit summer or
  // winter; the hook is the same one every save calls.
  async scheduled(controller, env, ctx) {
    if (!env.DEPLOY_HOOK) return;
    ctx.waitUntil(fetch(env.DEPLOY_HOOK, { method: 'POST' }).then((res) => {
      if (!res.ok) throw new Error(`Nightly rebuild: the deploy hook returned ${res.status}`);
    }));
  },
};
