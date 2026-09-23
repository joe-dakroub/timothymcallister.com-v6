// The site is prerendered, so this runs only for what is left dynamic — but it
// runs before every static file too, which is where the binding needs to be by
// the time anything asks.

import { hold } from './lib/bindings.js';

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

  // v5's security headers, which it sent from a `_headers` file. That file is
  // read only by Workers static assets; this site is served by the app, so it
  // was published as a download and every header in it was lost. They are set
  // here instead, on every response the app makes, as v5 wrote them — with one
  // addition: `'inline-speculation-rules'`, which lets the framework's inline
  // prefetch rules run under a policy that otherwise refuses inline script.
  app.use('*', async (c, next) => {
    await next();

    // A redirect's headers are immutable, and it has nothing to protect.
    if (c.res.status >= 300 && c.res.status < 400) return;

    for (const [name, value] of SECURITY_HEADERS) c.res.headers.set(name, value);
  });
}

const SECURITY_HEADERS = [
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  ['Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'inline-speculation-rules' 'wasm-unsafe-eval' https://maps.googleapis.com https://static.cloudflareinsights.com",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'img-src \'self\' data: blob: https:',
    "font-src 'self' https://fonts.gstatic.com",
    "connect-src 'self' data: blob: https://*.googleapis.com https://cloudflareinsights.com",
    "media-src 'self' https://media.timothymcallister.com",
    'frame-src https://www.youtube-nocookie.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ')],
];
