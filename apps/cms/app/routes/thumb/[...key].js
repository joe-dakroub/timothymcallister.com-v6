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

import { db, envVar, media } from '../../lib/db.js';
import { thumbnailUrl } from '../../lib/media.js';

export const GET = async ({ params }) => {
  // No media zone configured: a CMS running on Miniflare's local bucket, as the
  // browser tests do. There is nowhere to redirect to — the URL would be the
  // bare key, relative to this app, and a 404 — so the bytes come from the
  // bucket itself, unresized.
  if (!envVar('R2_PUBLIC_URL')) {
    const object = await (await media()).get(params.key);
    if (!object) return new Response('Not found', { status: 404 });
    // The stored disposition goes out with the bytes, as the media zone sends
    // it: an SVG is kept as an attachment so that opening one on its own
    // downloads it rather than running it. `nosniff` is the framework's, on
    // every response.
    const disposition = object.httpMetadata?.contentDisposition;
    return new Response(object.body, {
      headers: {
        'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'cache-control': 'private, max-age=60',
        ...(disposition ? { 'content-disposition': disposition } : {}),
      },
    });
  }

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
