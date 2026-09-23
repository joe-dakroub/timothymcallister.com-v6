// The site is prerendered, so this runs only for what is left dynamic — but it
// runs before every static file too, which is where the binding needs to be by
// the time anything asks.

import { hold } from './lib/bindings.js';

// Which paths the build must not write to a file because only middleware holds
// them back. The site is public, so there are none — declared rather than left
// out, because the build reads this name and an absent one reads as a typo.
export const gated = [];

/** @param {import('hono').Hono} app */
export default function server(app) {
  app.use('*', async (c, next) => {
    hold(c.env);
    await next();
  });
}
