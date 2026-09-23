// The only file in the app that knows which runtime it is on.
//
// On workerd the binding is there. On Node — `transclude-dev` and
// `transclude-build`, neither of which runs `app/server.js` — it is not, and the
// same D1 comes from Miniflare over the same sqlite file that `wrangler dev` uses.
// Nothing above this line can tell the difference, which is the point.

import { held } from './bindings.js';

// A variable, not a literal, and that is the whole trick. A literal specifier is
// followed by every bundler in the chain: Vite emits a chunk for it, and then
// wrangler's esbuild follows that chunk into miniflare and fails on `node:fs`,
// `path` and `fs/promises` — a worker that will not build because of a branch it
// can never take. Marking it external in vite.config.js is not enough, because
// wrangler does its own bundling pass afterwards and has no such setting.
// A specifier neither of them can resolve statically is left alone by both.
const NODE_D1 = '@tmc/content/d1-node';
const NODE_R2 = '@tmc/content/r2-s3';

/** @type {Promise<any> | null} */
let node = null;

/** @returns {Promise<any>} a D1Database */
export async function db() {
  const env = held();
  if (env?.DB) return env.DB;

  node ??= import(/* @vite-ignore */ NODE_D1).then((m) => m.resolveLocalD1());
  return node;
}

/** @returns {Promise<any>} an R2Bucket */
export async function media() {
  const env = held();
  if (env?.MEDIA) return env.MEDIA;

  // The real bucket, over R2's S3 API, when the environment carries credentials.
  // Miniflare's local R2 is a different and empty bucket, and a media library
  // showing nothing is not one — the old CMS avoided this by marking the binding
  // `remote`, which needs a binding to mark.
  const { r2FromEnv } = await import(/* @vite-ignore */ NODE_R2);
  const remote = r2FromEnv();
  if (remote) return remote;

  // Not hung off the database object: Miniflare's D1 is a proxy, and a property
  // set on it does not survive. Doing that was why `media()` returned undefined
  // and every page of the media library threw.
  const { resolveLocalR2 } = await import(/* @vite-ignore */ NODE_D1);
  return resolveLocalR2();
}

/**
 * A var, wherever it comes from. On workerd it is on `env`; on Node the wrangler
 * config's `vars` are not loaded, so the environment stands in.
 *
 * @param {string} name
 * @returns {string | undefined}
 */
export function envVar(name) {
  return held()?.[name] ?? globalThis.process?.env?.[name];
}
