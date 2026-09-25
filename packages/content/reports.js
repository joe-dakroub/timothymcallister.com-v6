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

/** @param {Request} request */
export async function acceptReports(request) {
  const body = await request.text();
  if (body.length > MAX_BYTES) return new Response(null, { status: 413 });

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

/** A URL with no query and no fragment, or the value as it came. */
function bare(value) {
  if (typeof value !== 'string') return value;
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value;
  }
}

/** The report with every URL in it cut back to its path. */
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, /url|uri|referrer/i.test(key) ? bare(v) : redact(v)]));
  }
  return value;
}
