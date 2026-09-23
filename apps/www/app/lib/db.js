// Where the site's data comes from, per runtime.
//
// Unlike the CMS, this app is *prerendered*: almost every loader runs at build
// time on Node, where nothing has called `hold` and there is no binding. That is
// exactly why it must not throw there. `held()` asks; `bindings()` would insist.
//
//   npm run dev / build   Miniflare, over the same sqlite the CMS writes
//   Workers Build         the D1 REST API, against the deployed database
//   workerd               the binding, for whatever is left dynamic
//
// All three are the same shape, so `snapshot.js` cannot tell them apart.

import { held } from './bindings.js';

// A variable, not a literal: a literal specifier is followed by Vite *and* then
// by wrangler's own esbuild pass, which walks it into miniflare and fails on
// `node:fs`. See apps/cms/app/lib/db.js.
const NODE_D1 = '@tmc/content/d1-node';
const REST_D1 = '@tmc/content/d1-rest';

/** @type {Promise<any> | null} */
let node = null;

/** @returns {Promise<any>} a D1Database */
export async function db() {
  const env = held();
  if (env?.DB) return env.DB;

  node ??= (async () => {
    const { d1RestFromEnv } = await import(/* @vite-ignore */ REST_D1);
    const remote = d1RestFromEnv();
    if (remote) return remote;

    const { resolveLocalD1 } = await import(/* @vite-ignore */ NODE_D1);
    return resolveLocalD1();
  })();

  return node;
}

/**
 * A var, wherever it comes from. At build time the wrangler config's `vars` are
 * not loaded, so the environment stands in.
 *
 * @param {string} name
 */
export function envVar(name) {
  return held()?.[name] ?? globalThis.process?.env?.[name];
}
