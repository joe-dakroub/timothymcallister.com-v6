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
import sitemapXml from './dist/static/sitemap.xml';
import config from './transclude.config.js';

// There is no JSON module type in Workers, so `wrangler.json` brings the manifest
// in as Text and it is parsed here. Importing it as an object gives a route table
// of `undefined` and a site of 404s that reads exactly like a routing bug.
const manifest = JSON.parse(/** @type {any} */ (manifestText));

/** Built on the first request, because that is when `env` exists. */
let app = null;

function appFor(env) {
  app ??= createApp({
    // No `sitemap` here: see `fetch` below.
    config: { ...config, sitemap: undefined, cookieSecret: env.COOKIE_SECRET ?? config.cookieSecret },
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
  async fetch(request, env, ctx) {
    // The sitemap is the file the build wrote, imported as Text the way the
    // route table is. It lists every page at its published URL, which takes the
    // snapshot, reached from the config through imports only Node resolves — so
    // the framework's own `/sitemap.xml` route, run here per request, was a 500,
    // and with that route off the file is not among the pages it serves.
    const response = new URL(request.url).pathname === '/sitemap.xml'
      ? new Response(sitemapXml, { headers: { 'content-type': 'application/xml; charset=utf-8' } })
      : await appFor(env).fetch(request, env, ctx);
    if (!env.NOINDEX) return response;

    // The staging copy is the whole site on a second hostname, and a search
    // engine that found it would index every page twice. Set in `env.staging`
    // only. A copy, because a redirect's headers are immutable.
    const copy = new Response(response.body, response);
    copy.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return copy;
  },
};
