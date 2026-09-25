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
import { headersFor } from './app/lib/headers.js';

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
    //
    // It carries the headers the app gives everything else, since it never
    // reaches the app's middleware, and an hour's lifetime.
    const response = new URL(request.url).pathname === '/sitemap.xml'
      ? new Response(sitemapXml, {
        headers: [
          ...headersFor(request.url),
          ['Content-Type', 'application/xml; charset=utf-8'],
          ['Cache-Control', 'public, max-age=3600'],
        ],
      })
      : await appFor(env).fetch(revalidating(request), env, ctx);
    if (unchanged(request, response)) return new Response(null, { status: 304, headers: response.headers });
    if (!env.NOINDEX) return response;

    // The staging copy is the whole site on a second hostname, and a search
    // engine that found it would index every page twice. Set in `env.staging`
    // only. A copy, because a redirect's headers are immutable.
    const copy = new Response(response.body, response);
    copy.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return copy;
  },
};

/**
 * Whether the browser already holds this response. The framework answers 304
 * for a page and a hashed asset, but the worker's handler for public/ never
 * does, so `/icons.svg` and the fonts downloaded in full on every
 * revalidation. The same comparison, made on whatever the app answered.
 *
 * @param {Request} request
 * @param {Response} response
 */
function unchanged(request, response) {
  const etag = response.headers.get('etag');
  const tags = request.headers.get('if-none-match');
  if (response.status !== 200 || !etag || !tags) return false;
  const strong = (tag) => tag.trim().replace(/^W\//, '');
  return tags.split(',').some((tag) => tag.trim() === '*' || strong(tag) === strong(etag));
}

/**
 * The request with its validators made strong again.
 *
 * The worker sends a strong ETag and Cloudflare, compressing the response on
 * the way out, marks it weak (`W/"…"`). The browser sends the weak one back in
 * `If-None-Match`, and the framework compares it strictly, so it never matched:
 * every revisit of a page, a script or an icon downloaded the whole body again
 * instead of getting a 304. `If-None-Match` is compared weakly by definition
 * (RFC 9110 §13.1.2), so dropping the `W/` is the comparison it should make.
 *
 * @param {Request} request
 */
function revalidating(request) {
  const tags = request.headers.get('if-none-match');
  if (!tags?.includes('W/')) return request;
  const headers = new Headers(request.headers);
  headers.set('if-none-match', tags.replace(/W\//g, ''));
  return new Request(request, { headers });
}
