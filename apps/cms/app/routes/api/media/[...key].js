// Delete one file, from a tile's ⋯ menu.
//
// The old admin's `DELETE /api/media/{key}`, with one difference kept on
// purpose: a file something still uses is refused, with the same count the
// asset page prints. The old endpoint deleted it anyway, and the site went on
// asking for an image that was no longer there.

import { db } from '../../../lib/db.js';
import { remove } from '../../../lib/media.js';
import { assetUses } from '@tmc/content/query';

/** @param {{ params: { key: string } }} ctx */
export const DELETE = async ({ params }) => {
  const database = await db();
  const uses = await assetUses(database, params.key);
  if (uses.length) {
    return Response.json(
      { error: `Still used by ${uses.length} ${uses.length === 1 ? 'entry' : 'entries'}.` },
      { status: 409 },
    );
  }

  await remove(params.key, database);
  return Response.json({ ok: true });
};
