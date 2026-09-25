// A video's still, served from the site rather than from YouTube.
//
// The facade shows YouTube's own still in place of each video until someone
// presses play. Asked for from i.ytimg.com, it told Google the visitor's
// address and the page they were on as the video scrolled near, before any
// click. `/video-stills/<id>/<file>` is answered by the site's worker instead:
// it fetches the still once and Cloudflare's edge keeps it, so a visitor's
// browser asks only this site. The build still asks YouTube which stills a
// video has (`stills` in `blocks.js`), from the build machine.

/** The stills YouTube makes, largest first, with their widths. */
export const STILLS = [['maxresdefault', 1280], ['sddefault', 640], ['hqdefault', 480], ['mqdefault', 320]];

const NAMES = new Set(STILLS.map(([name]) => name));
const ID = /^[A-Za-z0-9_-]{6,20}$/;

/** The site's address for a still. @param {string} id @param {string} name @param {'webp'|'jpg'} type */
export const stillPath = (id, name, type) => `/video-stills/${id}/${name}.${type}`;

/**
 * YouTube's address for a still, or null for anything that is not one — the
 * worker fetches only these, so the path cannot be used to fetch anything else.
 *
 * @param {string} id
 * @param {string} file e.g. `maxresdefault.webp`
 */
export function upstream(id, file) {
  const [, name, type] = /^([a-z]+)\.(webp|jpg)$/.exec(file) ?? [];
  if (!ID.test(id) || !NAMES.has(name)) return null;
  return type === 'webp' ? `https://i.ytimg.com/vi_webp/${id}/${name}.webp` : `https://i.ytimg.com/vi/${id}/${name}.jpg`;
}

// Thirty days. A video's still almost never changes, and when a still goes
// missing YouTube answers with a small placeholder, which the facade replaces.
const KEEP = 30 * 24 * 60 * 60;

/**
 * The worker's answer for `/video-stills/<id>/<file>`: YouTube's still, cached
 * at the edge. YouTube's status and body go through as they came, so a missing
 * still is still the 120px placeholder the facade looks for.
 *
 * @param {string} id
 * @param {string} file
 */
export async function serveStill(id, file) {
  const from = upstream(id, file);
  if (!from) return new Response(null, { status: 404 });
  /** @type {RequestInit & { cf?: object }} */
  const init = { cf: { cacheEverything: true, cacheTtl: KEEP } };
  let response;
  try {
    response = await fetch(from, init);
  } catch {
    return new Response(null, { status: 502 });
  }
  return new Response(response.body, {
    status: response.status,
    headers: {
      'Content-Type': response.headers.get('content-type') ?? 'image/jpeg',
      'Cache-Control': response.ok ? `public, max-age=${KEEP}` : 'public, max-age=3600',
    },
  });
}
