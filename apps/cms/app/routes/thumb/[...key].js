// A thumbnail for an R2 key, without the browser having to know how the media
// zone builds one. The element that shows a preview has a key and nothing else;
// composing `/cdn-cgi/image` URLs in the browser would put that knowledge in two
// places, and the second one would be the one that goes stale.
//
// A redirect rather than a proxy: the bytes should come from the media zone, not
// through this worker.
//
// Not under /media/. The media library's own catch-all page is `/media/:key{.+}`,
// which matches `/media/thumb/x.jpg` too — and it wins, so every thumbnail
// returned the asset page as HTML and every preview in the CMS was blank.

import { db } from '../../lib/db.js';
import { thumbnailUrl } from '../../lib/media.js';

export const GET = async ({ params }) => {
  const focal = await (await db())
    .prepare('SELECT focal_point FROM assets WHERE key = ?')
    .bind(params.key)
    .first('focal_point');

  return new Response(null, {
    status: 302,
    headers: {
      location: thumbnailUrl(params.key, 240, focal ?? undefined),
      'cache-control': 'private, max-age=60',
    },
  });
};
