// A page is an entry in the `pages` collection, so its editor is the one every
// other collection uses. This exists so the tree, the search results and the
// sidebar can all link to /pages/{id} — the URL an editor would guess — without a
// second copy of the editor behind it.
//
// It also answers the old editor's own URL, which was /pages/{slug}. Every
// bookmark and every link pasted into an email over the years has that shape,
// and a slug resolves to exactly one page.

import { db } from '../../lib/db.js';

/** @param {{ params: { id: string }, url: string }} ctx */
export const GET = async ({ params, url }) => {
  const id = /^\d+$/.test(params.id)
    ? params.id
    : await (await db())
      .prepare("SELECT id FROM entries WHERE collection = 'pages' AND slug = ?")
      .bind(params.id)
      .first('id');

  return Response.redirect(new URL(id == null ? '/pages' : `/collections/pages/${id}`, url), 302);
};
