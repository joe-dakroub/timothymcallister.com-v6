// A real D1 in Node, for the dev server, the site build and the importer.
//
// Miniflare runs the same workerd that `wrangler dev` runs, over the same sqlite
// file, so there is no shim whose bugs would show up as differences between dev
// and production. The path is wrangler's own: <state>/v3/d1, keyed by the
// database id rather than the binding name.
//
// Node only. Nothing in a worker bundle may import this — each app's
// `app/lib/db.js` reaches it through a dynamic import the workerd branch never
// takes, and each app's vite config marks `miniflare` and `node:*` external.

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Miniflare } from 'miniflare';

// Parked on globalThis rather than in a module variable: Vite invalidates SSR
// modules on every edit, and a module-scoped instance would spawn a second
// workerd on the same sqlite file at the first hot reload. That surfaces as
// SQLITE_BUSY several saves later, nowhere near the edit that caused it.
const SLOT = Symbol.for('tmc.miniflare');
// Separate from the database. Miniflare's D1 is a proxy and a property set on it
// does not survive, so hanging the disposer off it silently produced a `dispose`
// that disposed nothing and a test run that hung after the last assertion.
const DISPOSE = Symbol.for('tmc.miniflare.dispose');
// And the bucket, for the same reason: assigning it to the database object was
// the first version, and it silently did nothing.
const BUCKET = Symbol.for('tmc.miniflare.r2');

/**
 * @param {{ stateDir: string, migrationsDir?: string, databaseId: string, bucketName?: string }} opts
 * @returns {Promise<any>} the D1 binding, with the R2 bucket hung off `.MEDIA`
 */
export function localD1({ stateDir, migrationsDir, databaseId, bucketName }) {
  if (globalThis[SLOT]) return globalThis[SLOT];

  globalThis[SLOT] = (async () => {
    const mf = new Miniflare({
      modules: true,
      script: 'export default { fetch: () => new Response(null, { status: 404 }) };',
      d1Persist: path.join(stateDir, 'v3', 'd1'),
      ...(bucketName ? { r2Persist: path.join(stateDir, 'v3', 'r2'), r2Buckets: { MEDIA: bucketName } } : {}),
      d1Databases: { DB: databaseId },
    });

    const db = await mf.getD1Database('DB');
    if (bucketName) globalThis[BUCKET] = await mf.getR2Bucket('MEDIA');
    if (migrationsDir) await applyMigrations(db, migrationsDir);

    globalThis[DISPOSE] = () => mf.dispose();
    process.once('SIGINT', () => { mf.dispose(); process.exit(0); });

    return db;
  })();

  return globalThis[SLOT];
}

/** The local R2 bucket, once `localD1` has built the instance that owns it. */
export const localR2 = () => globalThis[BUCKET] ?? null;

/**
 * Shut the workerd down. A long-running process — the dev server, the site build —
 * never needs this, but `node --test` does: workerd is a child process, so an
 * undisposed instance holds the runner open after the last assertion and the run
 * looks like a hang rather than a leak.
 */
export async function disposeLocalD1() {
  const dispose = globalThis[DISPOSE];
  globalThis[SLOT] = null;
  globalThis[DISPOSE] = null;
  globalThis[BUCKET] = null;
  await dispose?.();
}

/**
 * Applied through the instance this process already owns, so `npm run dev` is a
 * one-command bootstrap on a fresh clone and two OS processes never hold the same
 * WAL file. `wrangler d1 migrations apply --local` stays correct — run it with the
 * dev server stopped.
 */
async function applyMigrations(db, dir) {
  await db.exec(
    'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
    'name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)',
  );
  const { results } = await db.prepare('SELECT name FROM d1_migrations').all();
  const applied = new Set(results.map((r) => r.name));

  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    for (const statement of splitStatements(readFileSync(path.join(dir, name), 'utf8'))) {
      await db.exec(statement);
    }
    await db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name).run();
    console.log(`[db] applied ${name}`);
  }
}

/**
 * Split on semicolons that end a statement. A trigger body holds its own, so
 * BEGIN…END is tracked rather than counted — splitting naively turns one trigger
 * into three syntax errors.
 */
function splitStatements(sql) {
  const out = [];
  let buf = '';
  let depth = 0;

  for (const line of sql.split('\n')) {
    const bare = line.replace(/--.*$/, '');
    if (/\bBEGIN\b/i.test(bare)) depth++;
    if (/\bEND\s*;/i.test(bare)) depth--;
    buf += `${line}\n`;
    if (depth === 0 && /;\s*$/.test(bare)) {
      if (buf.replace(/--.*$/gm, '').trim()) out.push(buf.trim());
      buf = '';
    }
  }
  if (buf.replace(/--.*$/gm, '').trim()) out.push(buf.trim());
  return out;
}
