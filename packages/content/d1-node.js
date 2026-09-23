// The Node entry point to the local database, reached only through a dynamic
// import whose specifier is a variable — see `app/lib/db.js` for why that matters.
//
// It takes no arguments so the caller needs to know nothing about paths: both
// `transclude-dev` and `transclude-build` run from an app directory, so the
// wrangler config is beside the working directory and the repo root is the
// nearest ancestor holding `migrations/`.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { disposeLocalD1, localD1, localR2 } from './d1-local.js';

export function resolveLocalD1() {
  const app = process.cwd();
  const repo = repoRootFrom(app);
  const wrangler = JSON.parse(readFileSync(path.join(app, 'wrangler.json'), 'utf8'));

  return releaseWhenIdle(localD1({
    // One state directory for both apps. Two of these would mean the site build
    // reading a database the CMS never wrote to.
    //
    // The tests override it. They write — creating entries, deleting them,
    // renumbering a page's siblings — and doing that to the development database
    // left it different from the one the migration was verified against.
    stateDir: process.env.TMC_STATE_DIR ?? path.join(repo, '.wrangler/state'),
    migrationsDir: path.join(repo, 'migrations'),
    databaseId: wrangler.d1_databases[0].database_id,
    bucketName: wrangler.r2_buckets?.[0]?.bucket_name,
  }));
}

/** The media bucket from the same Miniflare instance, built if it is not yet. */
export async function resolveLocalR2() {
  await resolveLocalD1();
  return localR2();
}

/** How long after the last query before the workerd behind it is shut down. */
const IDLE = 2000;

/**
 * Miniflare runs workerd as a child process, and that keeps Node alive. A server
 * wants exactly that; a build does not — `transclude-build` wrote the whole site
 * in three seconds and then sat there forever, which in Workers Build is a deploy
 * that never happens.
 *
 * Which of the two this is cannot be inferred, and guessing got it wrong: an
 * idle timer that fires during development disposes the instance the next request
 * needs, and every page after it fails with `Attempted to use poisoned stub`. So
 * the build says so, in its own npm script.
 */
const releasing = () => process.env.TMC_RELEASE_DB === '1';

function releaseWhenIdle(pending) {
  if (!releasing()) return pending;
  let timer = null;

  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { disposeLocalD1(); }, IDLE);
    timer.unref?.();
  };

  return pending.then((db) => {
    touch();
    return new Proxy(db, {
      get(target, key, receiver) {
        touch();
        const value = Reflect.get(target, key, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  });
}

function repoRootFrom(start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'migrations'))) return dir;
    if (path.dirname(dir) === dir) {
      throw new Error(`No migrations/ directory above ${start}: cannot find the repo root.`);
    }
  }
}
