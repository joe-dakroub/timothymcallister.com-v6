// R2, and the metadata that lives beside it.
//
// The bytes stay exactly where they were — the same bucket, behind the same
// custom domain, resized by the same `/cdn-cgi/image` — because nothing about the
// media was the problem. What moves is `content/assets.yaml`, which is now the
// `assets` table.

import { envVar, media } from './db.js';

// Derived from the extension, never from `file.type`. A browser will say whatever
// it is told to say, and this bucket is served from a subdomain of the site.
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
  mp4: 'video/mp4', pdf: 'application/pdf',
};

export class UnsupportedType extends Error {}

/**
 * A folder name as a key may carry it. It arrives in a form field, so only the
 * characters a folder here has ever used survive — letters, digits and dashes,
 * in segments — and a key can hold nothing a URL or a path would read as
 * structure: no `..`, no quote, no angle bracket, no space.
 *
 * @param {unknown} folder
 */
export function safeFolder(folder) {
  return String(folder ?? '').toLowerCase().split('/')
    .map((part) => part.replace(/[^a-z0-9-]/g, ''))
    .filter(Boolean)
    .join('/') || 'uploads';
}

/**
 * @param {File} file
 * @param {string} folder
 * @returns {Promise<{ key: string, url: string }>}
 */
export async function upload(file, folder) {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const contentType = MIME[ext];
  if (!contentType) throw new UnsupportedType(`Cannot upload a .${ext} file.`);

  // The uploaded name is discarded. Two editors uploading `photo.jpg` a year
  // apart should not collide, and a key derived from user input is a key that
  // can be guessed.
  const key = `${safeFolder(folder)}/${crypto.randomUUID()}.${ext}`;
  // The file itself, not `file.stream()`. A stream has no length until it has
  // been read, and two of the three buckets this runs against refuse one:
  // Miniflare's local R2 ("must have a known length") and `fetch` over the S3
  // API, which wants `duplex` for a streamed body. A File is a Blob, which all
  // three take with its size.
  //
  // An SVG is a document that can run script. Opened on its own at the media
  // domain — a sibling of the site — it would run there, so it is stored as an
  // attachment: a browser asked to navigate to one downloads it instead. An
  // `<img>` ignores the header and draws it as before.
  const httpMetadata = ext === 'svg' ? { contentType, contentDisposition: 'attachment' } : { contentType };
  await (await media()).put(key, file, { httpMetadata });

  return { key, url: publicUrl(key) };
}

/**
 * Take a file out of the bucket, and its metadata row with it.
 *
 * The caller checks `assetUses` first. This does not, because refusing here
 * would mean a second place that decides what "in use" means, and the page that
 * asks has to show the list either way.
 *
 * R2's `delete` is idempotent — a key that is already gone is not an error — so
 * a second press of a button does not fail.
 *
 * @param {string} key
 * @param {any} db
 */
export async function remove(key, db) {
  await (await media()).delete(key);
  await db.prepare('DELETE FROM assets WHERE key = ?1').bind(key).run();
}

/**
 * Where a browser fetches a file: the media zone. With no zone configured — a
 * CMS on Miniflare's local bucket, as the browser tests run — `/thumb/` serves
 * the bytes from the bucket instead, since the bare key would be a 404 here.
 *
 * @param {string} key
 */
export function publicUrl(key) {
  const base = envVar('R2_PUBLIC_URL');
  if (!base) return `/thumb/${key}`;
  return `${base.replace(/\/+$/, '')}/${key}`;
}

/**
 * A thumbnail, straight from the media zone. The browser talks to R2's own
 * domain, so the worker is not in the path at all.
 *
 * @param {string} key
 * @param {number} size
 * @param {string} [focal]  '65% 35%', as stored on the asset
 */
export function thumbnailUrl(key, size, focal) {
  if (key.endsWith('.svg')) return publicUrl(key);

  const base = envVar('IMAGE_RESIZE_BASE');
  if (!base) return publicUrl(key);

  const options = ['fit=cover', 'format=auto', 'quality=80', `width=${size}`, `height=${size}`];
  const gravity = focalToGravity(focal);
  if (gravity) options.push(`gravity=${gravity}`);

  return `${base.replace(/\/+$/, '')}/${options.join(',')}/${key}`;
}

/**
 * The whole image, resized but not cropped: what the focal point is chosen on.
 * A `thumbnailUrl` is a square already centred on the saved point, so a click on
 * it was measured against a crop that moved every time the point did. No height
 * and no gravity, so the picture is the one the site crops from.
 *
 * @param {string} key
 * @param {number} [width]
 */
export function previewUrl(key, width = 1280) {
  if (key.endsWith('.svg')) return publicUrl(key);

  const base = envVar('IMAGE_RESIZE_BASE');
  if (!base) return publicUrl(key);

  const options = ['fit=scale-down', 'format=auto', 'quality=85', `width=${width}`];
  return `${base.replace(/\/+$/, '')}/${options.join(',')}/${key}`;
}

/** '65% 35%' -> '0.65x0.35', which is what cdn-cgi/image wants. */
export function focalToGravity(focal) {
  const match = /^(\d+)%\s+(\d+)%$/.exec(String(focal ?? '').trim());
  return match ? `${Number(match[1]) / 100}x${Number(match[2]) / 100}` : '';
}

/**
 * Everything in a folder. R2 lists a thousand keys at a time and the whole bucket
 * is 231 objects, so one call is the whole answer.
 *
 * @param {string} folder
 */
export async function listFolder(folder) {
  const bucket = await media();
  const listed = await bucket.list({ prefix: folder ? `${folder}/` : undefined, limit: 1000 });

  return listed.objects.map((object) => ({
    key: object.key,
    size: object.size,
    uploaded: object.uploaded,
  }));
}

/** The folders in use, derived from the keys rather than configured anywhere. */
export async function folders() {
  const bucket = await media();
  const listed = await bucket.list({ limit: 1000, delimiter: '/' });
  return listed.delimitedPrefixes.map((p) => p.replace(/\/$/, ''));
}
