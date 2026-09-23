// `ctx` has no `env`, so the app holds it. This is the framework's own pattern
// (references/server.md, "Bindings") with one addition: `held`, which asks
// instead of throwing.
//
// The slot is a symbol in the global registry, not a module variable. Two
// bundlers touch this file: the build inlines a copy into `dist/server/entry.js`
// for the loaders, and wrangler bundles `worker.js` with a second one. A module
// variable is written in one copy and read in the other, and the only symptom is
// `bindings()` throwing in production with nothing logged at the seam. One
// symbol is one slot per isolate, however many copies of the module exist.
//
// `hold(env)` is called from `app/server.js` rather than from `worker.js`,
// because that file runs inside the bundle the loaders come from and before
// every route, endpoint and public file.
//
// No `node:` imports in this file. It ends up in the worker.

const SLOT = Symbol.for('tmc.bindings');

/** @param {any} env */
export const hold = (env) => {
  /** @type {any} */ (globalThis)[SLOT] = env;
};

/** The bindings, or an error naming why there are none. */
export const bindings = () => {
  const current = held();
  if (!current) throw new Error('No bindings: this app is not running off workerd.');
  return current;
};

/**
 * The bindings, or null. Used only by `db.js`, which has somewhere else to go —
 * the site build runs on Node, where nothing calls `hold`, and one throw there
 * would fail the whole build rather than fall through to the Node database.
 *
 * @returns {any}
 */
export const held = () => /** @type {any} */ (globalThis)[SLOT] ?? null;
