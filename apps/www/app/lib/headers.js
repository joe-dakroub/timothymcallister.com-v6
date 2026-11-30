// The headers every response from the site carries: v5's, which it sent from
// a `_headers` file, and what the September 2026 audits added. Imported by
// `app/server.js` for everything the app answers, and by `worker.js` for the
// sitemap, which the worker answers before the app runs. Constants only, so
// the second copy each bundle holds is harmless.

/**
 * The prerender rules the layout writes into every page, as a `<script
 * type="speculationrules">`. Every page the site publishes is a path ending in
 * a slash, so the rules name that shape rather than listing the pages: then
 * the text is the same on every page and in every build, and the policy can
 * allow it by its hash. `'inline-speculation-rules'` allowed it before, and
 * Safari, which runs no speculation rules, reports that keyword as an invalid
 * source on every page. A link with a query — a year on /performances/ — is
 * left out: it is the same page.
 *
 * `moderate` starts on hover or pointerdown, so a visitor who points at a link
 * gets the page already run, and one who does not costs nothing.
 */
export const SPECULATION_RULES = {
  prerender: [{
    where: {
      and: [
        { or: [{ href_matches: '/' }, { href_matches: '/*/' }] },
        { not: { selector_matches: 'a[href*="?"]' } },
      ],
    },
    eagerness: 'moderate',
  }],
};

/**
 * The SHA-256 of `SPECULATION_RULES` as the layout writes them, which is
 * `JSON.stringify` of the object. `test/site.test.js` hashes the script in
 * every built page against this, so a change to the rules that leaves this
 * behind fails there rather than in a browser that refuses to run them.
 */
const SPECULATION_HASH = "'sha256-CUx0Gi5UxhwfWpcg8cGN3ZW52kEay4Q8cvIuJxg/130='";

/**
 * The policy, as a list of directives. The enforced one is v5's with the
 * reporting added; the report-only one is where it is going, sent beside it so
 * the reports say what a stricter policy would break before it breaks it.
 */
const ENFORCED = [
  "default-src 'self'",
  // `'report-sample'` puts the first characters of a refused script in the
  // report, which is what tells an injection from a browser extension.
  `script-src 'self' ${SPECULATION_HASH} 'wasm-unsafe-eval' https://maps.googleapis.com 'report-sample'`,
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
// string, and the one script URL it sets — the Maps loader — goes through the
// `maps` policy in `performances-map.js`, so a report here is Maps's own code
// or something that should not be there. No `trusted-types` list of policy
// names: Maps creates its own, and naming only the site's would report those.
// `upgrade-insecure-requests` is left out: a report-only policy cannot upgrade
// anything, and Chrome says so in the console on every page.
const REPORT_ONLY = ENFORCED.filter((directive) => directive !== 'upgrade-insecure-requests').map((directive) =>
  directive.startsWith('img-src ')
    ? "img-src 'self' data: blob: https://media.timothymcallister.com https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com"
    : directive,
).concat("require-trusted-types-for 'script'");

export const SECURITY_HEADERS = [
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
  // `frame-ancestors 'none'` is what a current browser reads; this is for
  // one that predates it, as the CMS already sends.
  ['X-Frame-Options', 'DENY'],
  ['X-Content-Type-Options', 'nosniff'],
  // `default`, so deprecation and intervention reports come here too.
  ['Reporting-Endpoints', 'default="/reports"'],
  ['Content-Security-Policy', ENFORCED.join('; ')],
  ['Content-Security-Policy-Report-Only', REPORT_ONLY.join('; ')],
];

/**
 * The headers for a response to `url`. Over plain HTTP — the dev server
 * reached from a phone at the machine's LAN address — without the two that
 * only mean something over HTTPS. `upgrade-insecure-requests` sends every
 * request the page makes to `https://`, which the dev server does not answer,
 * so a phone got a page with no stylesheet and links that went nowhere.
 * Browsers leave `localhost` alone, which is why a desktop never showed it.
 * HSTS over HTTP is ignored anyway. Production is always HTTPS.
 *
 * @param {string} url
 */
export function headersFor(url) {
  if (new URL(url).protocol === 'https:') return SECURITY_HEADERS;
  return SECURITY_HEADERS
    .filter(([name]) => name !== 'Strict-Transport-Security')
    .map(([name, value]) => [name, name === 'Content-Security-Policy' ? PLAIN_HTTP_POLICY : value]);
}

const PLAIN_HTTP_POLICY = ENFORCED.filter((directive) => directive !== 'upgrade-insecure-requests').join('; ');
