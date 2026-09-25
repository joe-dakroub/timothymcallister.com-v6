// The real R2 bucket, for a process that has no binding.
//
// In production the CMS has one. `wrangler dev` can borrow it with
// `"remote": true`, which is what the old CMS did — but `transclude-dev` is Node
// and Vite, not workerd, so there is no binding to make remote. Miniflare's local
// R2 is a different, empty bucket, and a media library showing nothing is not a
// media library.
//
// So in development this talks to R2's S3 API with the same credentials the old
// repo's upload script used. It presents the three methods the CMS actually
// calls, and no more: anything else should fail loudly rather than half-work.
//
// Node only.

import { AwsClient } from 'aws4fetch';

/**
 * @param {{ accountId: string, accessKeyId: string, secretAccessKey: string, bucket: string }} config
 */
export function r2OverS3({ accountId, accessKeyId, secretAccessKey, bucket }) {
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  const origin = `https://${accountId}.r2.cloudflarestorage.com/${bucket}`;

  const send = async (url, init) => {
    const res = await aws.fetch(url, init);
    if (!res.ok && res.status !== 404) {
      throw new Error(`R2 ${init?.method ?? 'GET'} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    return res;
  };

  return {
    /** @param {{ prefix?: string, limit?: number, delimiter?: string }} [opts] */
    async list(opts = {}) {
      const query = new URLSearchParams({ 'list-type': '2', 'max-keys': String(opts.limit ?? 1000) });
      if (opts.prefix) query.set('prefix', opts.prefix);
      if (opts.delimiter) query.set('delimiter', opts.delimiter);

      const xml = await (await send(`${origin}?${query}`)).text();

      // A hand-rolled read of the two elements that matter. Pulling in an XML
      // parser for a development-only path would be a dependency the worker
      // build has to be kept away from.
      const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, entry]) => ({
        key: text(entry, 'Key'),
        size: Number(text(entry, 'Size')),
        uploaded: new Date(text(entry, 'LastModified')),
      }));

      const delimitedPrefixes = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)]
        .map(([, entry]) => text(entry, 'Prefix'));

      return { objects, delimitedPrefixes, truncated: text(xml, 'IsTruncated') === 'true' };
    },

    async get(key) {
      const res = await send(`${origin}/${encodePath(key)}`);
      return res.status === 404 ? null : { body: res.body, size: Number(res.headers.get('content-length')) };
    },

    async put(key, body, options = {}) {
      await send(`${origin}/${encodePath(key)}`, {
        method: 'PUT',
        body,
        // The binding's `httpMetadata`, as the headers S3 stores it from. The
        // disposition matters for an SVG, which the media host must hand out
        // as a download rather than as a page that can run script.
        headers: Object.fromEntries(Object.entries({
          'content-type': options.httpMetadata?.contentType,
          'content-disposition': options.httpMetadata?.contentDisposition,
        }).filter(([, value]) => value)),
      });
    },

    async delete(key) {
      await send(`${origin}/${encodePath(key)}`, { method: 'DELETE' });
    },
  };
}

/**
 * The five entities XML predefines, plus numeric references.
 *
 * S3 encodes a listing as XML, so a key holding an ampersand comes back as
 * `&amp;` — and read raw, that is what the key becomes. One hero image is named
 * `…jul-31-&-aug-1…`, and it was seeded into the local bucket as
 * `…jul-31-&amp;-aug-1…`: a thumbnail that would not load, a media field that
 * could not find its own file in the gallery, and nothing anywhere saying why.
 *
 * @param {string} value
 */
const decode = (value) => value
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  // Last, so `&amp;lt;` decodes to `&lt;` rather than to `<`.
  .replace(/&amp;/g, '&');

const text = (xml, tag) =>
  decode(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1] ?? '');
const encodePath = (key) => String(key).split('/').map(encodeURIComponent).join('/');

/** The bucket if the environment describes one, otherwise nothing. */
export function r2FromEnv(env = globalThis.process?.env ?? {}) {
  const { CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = env;
  if (!CLOUDFLARE_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) return null;

  return r2OverS3({
    accountId: CLOUDFLARE_ACCOUNT_ID,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_BUCKET,
  });
}
