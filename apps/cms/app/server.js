// Middleware, which is where the bindings arrive and where the guard goes.
//
// This runs before every route, endpoint and public file, and — unlike
// `worker.js` — it runs inside the SSR bundle, so the module it writes to is the
// one the loaders read. See `app/lib/bindings.js` for why that distinction is
// load-bearing rather than stylistic.

import { hold } from './lib/bindings.js';
import { requireAccess } from './lib/access.js';

// Which paths the build must not write to a file because only middleware holds
// them back. Empty on purpose, and declared rather than left out: middleware
// does not run during a build, so a page gated only from here would otherwise be
// prerendered and served by any static host. This app is a Worker, and the guard
// below runs ahead of the static handler, so it covers the two files the build
// does write — `404.html` and `robots.txt`.
export const gated = [];

/** @param {import('hono').Hono} app */
export default function server(app) {
  // First: the guard reads TEAM_DOMAIN and POLICY_AUD off the same env.
  app.use('*', async (c, next) => {
    hold(c.env);
    await next();
  });

  // One guard for everything, public files included. A route cannot forget it.
  app.use('*', requireAccess);

  // Browsers ask for /favicon.ico whatever the page links. The old worker
  // answered with the SVG it shipped, so the console did not 404 on every page;
  // a redirect gets the same file with its own content type.
  app.get('/favicon.ico', (c) => c.redirect('/favicon.svg', 301));

  // The CMS is one person editing their own site. Nothing here should ever be
  // held by a cache it does not control.
  app.use('*', async (c, next) => {
    await next();

    // A `Response.redirect()` has immutable headers, and setting one throws
    // `TypeError: immutable` — which surfaced as a 500 on every save, from the
    // middleware rather than from the save. A redirect carries no body to cache,
    // so there is nothing to say about it anyway.
    if (c.res.status >= 300 && c.res.status < 400) return;

    c.res.headers.set('Cache-Control', 'private, no-store');
    for (const [name, value] of SECURITY_HEADERS) c.res.headers.set(name, value);
  });
}

// The v5 admin sent none of these. The one that matters most is framing: every
// action here is one click — Delete, Save & Publish, Trigger build — and a page
// that framed the CMS invisibly could aim a visitor's click at any of them. The
// referrer policy is `strict-origin-when-cross-origin`, not `same-origin`: the
// Maps key is restricted by referrer, and a request with none is refused.
// No script policy: the CMS runs an inline theme script, loads Maps, and embeds
// PDFs from the media domain, and a policy wrong about any of those breaks it.
const SECURITY_HEADERS = [
  ['Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"],
  ['X-Frame-Options', 'DENY'],
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
];
