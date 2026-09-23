// Telling the public site to rebuild.
//
// Every save is a publish, exactly as it was when every save was a commit. The
// difference is that the editor no longer waits for it: `ctx.after` takes a
// promise the response does not depend on, which on workerd is `waitUntil`.
//
// It takes the promise, not a function returning one — a function is refused,
// since wrapping it would resolve to the function and run nothing.

import { envVar } from './db.js';

/**
 * @param {(work: Promise<unknown>) => void} after
 */
export function publish(after) {
  const hook = envVar('DEPLOY_HOOK');

  // Absent in development, and that is not an error: there is no site to rebuild.
  if (!hook) return false;

  after(fetch(hook, { method: 'POST' }).then((res) => {
    // A rejection reaches `onError` with the request that started it. Without
    // this, a hook that answers 502 is a resolved promise and the editor sees a
    // save that silently never publishes.
    if (!res.ok) throw new Error(`Deploy hook returned ${res.status}`);
  }));

  return true;
}
