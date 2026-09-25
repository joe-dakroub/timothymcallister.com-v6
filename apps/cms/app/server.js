// Middleware, which is where the bindings arrive and where the guard goes.
//
// This runs before every route, endpoint and public file, and — unlike
// `worker.js` — it runs inside the SSR bundle, so the module it writes to is the
// one the loaders read. See `app/lib/bindings.js` for why that distinction is
// load-bearing rather than stylistic.

import { hold } from './lib/bindings.js';
import { requireAccess } from './lib/access.js';
import { acceptReports } from '@tmc/content/reports';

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

  // Fetch Metadata, ahead of everything else: another site may send someone
  // here by a link, and may do nothing more. A cross-site request that is not a
  // top-level GET navigation — an image tag pointed at `/thumb/`, a script tag
  // at a fragment, a form aimed at a save — is refused before it reaches the
  // guard. A browser that sends no `Sec-Fetch-Site` is let through, and the
  // guard and the CSRF check still stand behind this.
  app.use('*', async (c, next) => {
    const site = c.req.header('sec-fetch-site');
    const navigation = c.req.method === 'GET' && c.req.header('sec-fetch-mode') === 'navigate';
    if (site === 'cross-site' && !navigation) return c.text('Cross-site request refused.', 403);
    await next();
  });

  // Where `Reporting-Endpoints` below sends the browser's reports. Ahead of the
  // guard, because a browser sends a report with no credentials, so it never
  // carries the Access token; it only writes a log line. Cloudflare Access in
  // front of the worker needs a Bypass policy for this one path, or the edge
  // refuses the reports before they get here (docs/deploy.md).
  app.post('/reports', (c) => acceptReports(c.req.raw));

  // One guard for everything, public files included. A route cannot forget it.
  app.use('*', requireAccess);

  // Browsers ask for /favicon.ico whatever the page links. The old worker
  // answered with the SVG it shipped, so the console did not 404 on every page;
  // a redirect gets the same file with its own content type.
  app.get('/favicon.ico', (c) => c.redirect('/favicon.svg', 301));

  app.use('*', async (c, next) => {
    await next();

    // A copy, so every response's headers can be set. `Response.redirect()`
    // returns immutable headers, and setting one throws `TypeError: immutable`
    // — which surfaced as a 500 on every save. Redirects used to be skipped for
    // that reason, and so went out with no policy at all.
    c.res = new Response(c.res.body, c.res);
    const headers = c.res.headers;

    // The CMS is one person editing their own site, and no page of it should be
    // held by a cache it does not control. The hashed `/assets/` are the
    // exception: their names change with their bytes, and the framework says
    // `immutable` — which this used to overwrite with `no-store`, so every page
    // view downloaded the stylesheet and the scripts again. A response that
    // already says how long to keep it (`/thumb/`'s minute) keeps that.
    const page = (headers.get('Content-Type') ?? '').startsWith('text/html');
    if (page || !headers.has('Cache-Control')) headers.set('Cache-Control', 'private, no-store');

    for (const [name, value] of SECURITY_HEADERS) headers.set(name, value);
    // The answer depends on the Fetch Metadata check above.
    headers.append('Vary', 'Sec-Fetch-Site, Sec-Fetch-Mode');

    // A full page gets a script policy with a nonce of its own. A fragment is
    // HTML another page inserts, where no script runs, so it needs none.
    const fragment = new URL(c.req.url).searchParams.has('fragment');
    if (page && !fragment && c.res.body) {
      const nonce = freshNonce();
      const html = await c.res.text();
      c.res = new Response(withNonce(html, nonce), c.res);
      c.res.headers.set('Content-Security-Policy-Report-Only', scriptPolicy(nonce));
    }
  });
}

/** 128 random bits, base64 — what a nonce needs to be unguessable. */
function freshNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Every `<script>` tag in a page, carrying the nonce. The CMS writes its own
 * markup and never puts the text `<script` inside one — CLAUDE.md's rule
 * against `</script>` in a server script is the same parser at work — so a
 * pattern on the tag is the parser's own rule, not an approximation of it.
 *
 * @param {string} html
 * @param {string} nonce
 */
function withNonce(html, nonce) {
  return html.replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`);
}

/**
 * The script policy the security guide asks for: a nonce and
 * `'strict-dynamic'`, so a page's own scripts run and whatever they load runs
 * too — the Places SDK that `place-autocomplete` inserts — with no host list to
 * outgrow. Report-only for now: the Maps SDK is loaded only with a real key on
 * a real hostname, which no test here has, so the reports say what enforcing
 * it would break before it breaks the editor. Styles stay open: the editor
 * sets `style="…"` from the model, and CSS cannot run code.
 *
 * @param {string} nonce
 */
function scriptPolicy(nonce) {
  return [
    `script-src 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' 'report-sample'`,
    "object-src https://media.timothymcallister.com",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'report-to default',
  ].join('; ');
}

// The v5 admin sent none of these. The one that matters most is framing: every
// action here is one click — Delete, Save & Publish, Trigger build — and a page
// that framed the CMS invisibly could aim a visitor's click at any of them. The
// referrer policy is `strict-origin-when-cross-origin`, not `same-origin`: the
// Maps key is restricted by referrer, and a request with none is refused.
// The script policy is per page, above, and report-only.
const SECURITY_HEADERS = [
  ['Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; report-to default"],
  ['X-Frame-Options', 'DENY'],
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  // Nothing opens the CMS in a window it needs a handle to, and nothing else
  // has any business embedding what it serves.
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  // Every powerful feature the CMS does not use. The venue search does not ask
  // for a location; it searches by name.
  ['Permissions-Policy', [
    'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()', 'serial=()', 'hid=()',
    'bluetooth=()', 'midi=()', 'magnetometer=()', 'accelerometer=()', 'gyroscope=()', 'display-capture=()',
  ].join(', ')],
  ['Reporting-Endpoints', 'default="/reports"'],
];
