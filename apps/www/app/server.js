// The site is prerendered, so this runs only for what is left dynamic — but it
// runs before every static file too, which is where the binding needs to be by
// the time anything asks.

import { hold } from './lib/bindings.js';
import { acceptReports } from '@tmc/content/reports';

// Which paths the build must not write to a file because only middleware holds
// them back. The site is public, so there are none — declared rather than left
// out, because the build reads this name and an absent one reads as a typo.
export const gated = [];

/** @param {import('hono').Hono} app */
export default function server(app) {
  app.use('*', async (c, next) => {
    hold(c.env);
    await next();
  });

  // Where `Reporting-Endpoints` below sends the browser's reports.
  app.post('/reports', (c) => acceptReports(c.req.raw));

  // v5's security headers, which it sent from a `_headers` file. That file is
  // read only by Workers static assets; this site is served by the app, so it
  // was published as a download and every header in it was lost. They are set
  // here instead, on every response the app makes, as v5 wrote them — with
  // `'inline-speculation-rules'`, which lets the layout's inline prerender
  // rules run under a policy that otherwise refuses inline script, and without
  // Cloudflare's Web Analytics hosts: its automatic setup is off, so nothing
  // loads the beacon or reports to it. September 2026 added what the Modern Web
  // Guidance security guide asks for: reports to `/reports`, a stricter policy
  // in report-only beside the enforced one, COOP and CORP, and a
  // Permissions-Policy covering every feature the site does not use.
  app.use('*', async (c, next) => {
    await next();

    // A redirect's headers are immutable, and it has nothing to protect.
    if (c.res.status >= 300 && c.res.status < 400) return;

    for (const [name, value] of SECURITY_HEADERS) c.res.headers.set(name, value);

    // A file from public/ left the worker with a validator and no lifetime, so
    // a browser asked again for every font on every page. Pages revalidate and
    // the hashed `/assets/` keep for a year, and both say so already; the rest
    // is public/, which gets a lifetime here.
    const where = new URL(c.req.url).pathname;
    const page = (c.res.headers.get('Content-Type') ?? '').startsWith('text/html');
    if (c.res.status === 200 && !page && !where.startsWith('/assets/')) {
      c.res.headers.set('Cache-Control', lifetimeFor(where));
    }
  });
}

/**
 * How long a browser keeps a file from public/. A font's name changes when its
 * bytes do — they are v5's subsets, unchanged since — so a year. Everything
 * else keeps its name across an edit (`/icons.svg`, the map pin, the icons),
 * so a day: long enough to spare every page view after the first, short
 * enough that a change reaches a returning visitor by tomorrow.
 *
 * @param {string} path
 */
function lifetimeFor(path) {
  return path.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';
}

/**
 * The policy, as a list of directives. The enforced one is v5's with the
 * reporting added; the report-only one is where it is going, sent beside it so
 * the reports say what a stricter policy would break before it breaks it.
 */
const ENFORCED = [
  "default-src 'self'",
  // `'report-sample'` puts the first characters of a refused script in the
  // report, which is what tells an injection from a browser extension.
  "script-src 'self' 'inline-speculation-rules' 'wasm-unsafe-eval' https://maps.googleapis.com 'report-sample'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' data: blob: https://*.googleapis.com",
  "media-src 'self' https://media.timothymcallister.com",
  'frame-src https://www.youtube-nocookie.com',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
  'report-to default',
];

// The same policy with images narrowed to the hosts the site and Google Maps
// use, and Trusted Types required: no script on the site writes HTML from a
// string, so a report here is Maps or something that should not be there.
// `upgrade-insecure-requests` is left out: a report-only policy cannot upgrade
// anything, and Chrome says so in the console on every page.
const REPORT_ONLY = ENFORCED.filter((directive) => directive !== 'upgrade-insecure-requests').map((directive) =>
  directive.startsWith('img-src ')
    ? "img-src 'self' data: blob: https://media.timothymcallister.com https://i.ytimg.com https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com"
    : directive,
).concat("require-trusted-types-for 'script'");

const SECURITY_HEADERS = [
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  // Every powerful feature the site does not use, off for it and for the
  // frames it embeds. Not `focus-without-user-activation`, which the guide
  // names: Chrome ships it only behind an origin trial and warns on every page
  // that names it.
  ['Permissions-Policy', [
    'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()', 'serial=()', 'hid=()',
    'bluetooth=()', 'midi=()', 'magnetometer=()', 'accelerometer=()', 'gyroscope=()',
    'display-capture=()',
  ].join(', ')],
  // No window this site opens needs a handle back to it, and nothing else
  // needs to embed what it serves.
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-site'],
  // `default`, so deprecation and intervention reports come here too.
  ['Reporting-Endpoints', 'default="/reports"'],
  ['Content-Security-Policy', ENFORCED.join('; ')],
  ['Content-Security-Policy-Report-Only', REPORT_ONLY.join('; ')],
];
