// Cloudflare Access, verified rather than trusted.
//
// The old worker read `cf-access-authenticated-user-email` and believed it. That
// was safe only because `workers_dev = false` left no path to the worker that did
// not pass through Access — one misconfiguration away from an open CMS. Here the
// `Cf-Access-Jwt-Assertion` is verified against the team's public keys, and the
// email comes out of the verified payload.
//
// `jose` is WebCrypto only, no WebAssembly, which matters: workerd refuses to
// compile Wasm at runtime.

import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';

// Per isolate. `jose` caches the key set in this closure and refetches on an
// unrecognised `kid`, which is the whole key-rotation story. Building it per
// request would fetch the certificates on every page view.
/** @type {ReturnType<typeof createRemoteJWKSet> | null} */
let jwks = null;

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * @param {import('hono').Context} c
 * @param {() => Promise<void>} next
 */
export async function requireAccess(c, next) {
  const { TEAM_DOMAIN, POLICY_AUD } = c.env ?? {};

  // Dev has no Access in front of it. The check is on the hostname rather than on
  // whether the config happens to be set, so a production deploy that lost its
  // configuration fails closed instead of silently opening.
  if (LOCAL.has(new URL(c.req.url).hostname)) {
    c.set('email', 'dev@localhost');
    return next();
  }

  if (!TEAM_DOMAIN || !POLICY_AUD) {
    return c.text('Access is not configured: TEAM_DOMAIN and POLICY_AUD are required.', 500);
  }

  const token = c.req.header('cf-access-jwt-assertion');
  if (!token) return c.text('Missing Cf-Access-Jwt-Assertion.', 403);

  jwks ??= createRemoteJWKSet(new URL(`${TEAM_DOMAIN}/cdn-cgi/access/certs`));

  try {
    // RS256 is what Access signs with. Named, so no other algorithm a token
    // declares is ever tried against these keys.
    const { payload } = await jwtVerify(token, jwks, { issuer: TEAM_DOMAIN, audience: POLICY_AUD, algorithms: ['RS256'] });
    c.set('email', String(payload.email ?? ''));
  } catch (err) {
    // The reason goes to the log, not to a caller who is not signed in: which
    // check a forged token failed is exactly what its author wants to know.
    console.warn(`Access token refused: ${err.message}`);
    return c.text('Invalid Access token.', 403);
  }

  return next();
}

/**
 * Who is signed in, for the layout to show.
 *
 * A loader gets `ctx`, which carries no Hono context, so `c.set('email')` above
 * cannot reach it — this reads the token again. It *decodes* rather than
 * verifies, which is safe only because the guard above already ran and refused
 * every request that got this far with an invalid one. Verifying twice per page
 * view would buy nothing.
 *
 * @param {Request | null} request
 * @returns {string}
 */
export function signedInEmail(request) {
  const token = request?.headers.get('cf-access-jwt-assertion');
  if (!token) return 'dev@localhost';

  try {
    return String(decodeJwt(token).email ?? '');
  } catch {
    return '';
  }
}
