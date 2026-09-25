// Where browsers send what the security headers refuse: CSP violations from the
// enforced policy and the report-only one, and deprecation and intervention
// reports, through `Reporting-Endpoints`. Both apps mount it from their
// `app/server.js`.
//
// Each report is one log line, which Workers Logs keeps and `wrangler tail`
// shows. Nothing is stored. A page URL loses its query and fragment first, so a
// report cannot carry anything a visitor typed into one.
//
// Mounted with `app.post` in middleware, not as a route file. The site's
// catch-all page answers every path, and the framework registers a page's POST
// handler before any endpoint's, so `routes/reports.js` was never reached:
// every report was a 405 from `[...path].html`.

const MAX_BYTES = 64 * 1024;

// The two types browsers send reports as: the Reporting API's, and the
// `report-uri` one some still use for CSP. Anything else is not a browser
// reporting, and is refused before it is read.
const TYPES = new Set(['application/reports+json', 'application/csp-report']);

/** @param {Request} request */
export async function acceptReports(request) {
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!TYPES.has(type)) return new Response(null, { status: 415 });

  // Refused on the length it declares, before anything is read, and then read
  // no further than the limit, since a body need not declare one. Bytes, not
  // characters: a string's length undercounts anything outside ASCII.
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
  const body = await capped(request, MAX_BYTES);
  if (body == null) return new Response(null, { status: 413 });

  let reports;
  try {
    reports = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }

  for (const report of Array.isArray(reports) ? reports : [reports]) {
    console.log(JSON.stringify({ report: redact(report) }));
  }
  return new Response(null, { status: 204 });
}

/**
 * The body as text, or null past `limit` bytes.
 *
 * @param {Request} request
 * @param {number} limit
 */
async function capped(request, limit) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** A web URL with no query and no fragment, or the value as it came. */
function bare(value) {
  if (typeof value !== 'string' || !/^(https?|wss?):\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value;
  }
}

/**
 * The report with every web URL in it cut back to its path — by what a value
 * is, not by what its key is called. Keys vary between report types and
 * browsers (`url`, `blockedURL`, `sourceFile`, `source-file`, `document-uri`),
 * and a list of names missed `sourceFile`.
 */
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, redact(v)]));
  }
  return bare(value);
}
