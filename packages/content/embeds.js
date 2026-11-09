// Pictures and videos inside a body, as markdown already writes them.
//
// A news entry can carry a picture or a YouTube video between its paragraphs.
// Nothing in the model changes for that: an image is markdown's own
// `![alt](key "caption")`, and a video is a YouTube address alone on its line,
// which GFM has already turned into a link whose text is its address. Each one
// is found in the rendered HTML as a paragraph holding nothing else, and is
// replaced whole by what the caller draws for it — the site a resized image
// and a video facade, the CMS's preview a plain picture of each.
//
// Only a *bare* address becomes a video. "[Preview video](https://youtu.be/…)"
// on its own line is a link someone wrote on purpose, and one news entry has
// exactly that; it stays a link.

/**
 * The id of a YouTube video at this address, or '' when it is not one.
 *
 * @param {string} url
 */
export function youtubeId(url) {
  let parsed;
  try {
    parsed = new URL(String(url ?? '').trim());
  } catch {
    return '';
  }
  if (!/^https?:$/.test(parsed.protocol)) return '';

  const host = parsed.hostname.replace(/^(www|m|music)\./, '');
  const path = parsed.pathname.split('/').filter(Boolean);
  let id = '';
  if (host === 'youtu.be') id = path[0] ?? '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (path[0] === 'watch') id = parsed.searchParams.get('v') ?? '';
    else if (['embed', 'shorts', 'live', 'v'].includes(path[0] ?? '')) id = path[1] ?? '';
  }
  return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : '';
}

/**
 * What a file from the media library is, by its extension — the same reading
 * the CMS uploads by (`MIME` in its `media.js`). `![…](key)` is how the editor
 * writes every one of them; each kind is drawn as itself.
 *
 * @param {string} src
 * @returns {'image'|'audio'|'video'|'file'}
 */
export function kindOf(src) {
  const path = String(src ?? '').split(/[?#]/)[0].toLowerCase();
  if (/\.(mp3|wav|m4a|ogg)$/.test(path)) return 'audio';
  if (/\.(mp4|mov|webm)$/.test(path)) return 'video';
  if (/\.(pdf|docx?|zip)$/.test(path)) return 'file';
  return 'image';
}

/** A file's own name, for when nothing else names it. @param {string} src */
export function fileName(src) {
  const name = String(src ?? '').split(/[?#]/)[0].split('/').pop() ?? '';
  try {
    return decodeURIComponent(name);
  } catch {
    // A key is already decoded (`key` below), and may hold a bare `%`.
    return name;
  }
}

/**
 * @typedef {object} Picture
 * @property {string} src     what the markdown named: a media key or an address
 * @property {string} alt
 * @property {string} caption the markdown title, if it had one
 */

/**
 * @typedef {object} Drawers
 * @property {(picture: Picture) => string} image  HTML for one picture
 * @property {(id: string, url: string) => string} video  HTML for one video
 */

const IMG = /<img\b[^>]*>/gi;
const ONLY_IMAGES = /^(?:\s*<img\b[^>]*>\s*(?:<br\s*\/?>)?\s*)+$/i;
const BARE_LINK = /^\s*<a\b[^>]*\bhref="([^"]*)"[^>]*>([^<]*)<\/a>\s*$/i;

/**
 * Every paragraph that holds only pictures, or only one bare YouTube address,
 * drawn by `drawers` instead. Anything else is left exactly as it was.
 *
 * @param {string} html  rendered markdown
 * @param {Drawers} drawers
 */
export function embeds(html, drawers) {
  return String(html ?? '').replace(/<p>([\s\S]*?)<\/p>/g, (whole, inner) => {
    if (ONLY_IMAGES.test(inner)) {
      return (inner.match(IMG) ?? []).map((tag) => drawers.image({
        src: key(attr(tag, 'src')),
        alt: attr(tag, 'alt'),
        caption: attr(tag, 'title'),
      })).join('\n');
    }

    const link = BARE_LINK.exec(inner);
    if (link) {
      const href = decode(link[1]);
      const id = youtubeId(href);
      // The text is the address itself — what GFM writes for a bare one. The
      // typographic pass may have touched it, so it is compared loosely.
      if (id && /^\s*https?:\/\//.test(decode(link[2])) && youtubeId(decode(link[2]).replace(/[–—]/g, '-')) === id) {
        return drawers.video(id, href);
      }
    }
    return whole;
  });
}

/**
 * Every picture and video taken out, for a place that shows a body's text
 * alone — the home page's news rotator, which clamps it to four lines.
 *
 * @param {string} html
 */
export const withoutEmbeds = (html) => embeds(html, { image: () => '', video: () => '' });

/**
 * `marked` percent-encodes a destination, so `![](<news/my photo.jpg>)` arrives
 * as `news/my%20photo.jpg`. A media key is read back to what it was, since
 * whoever draws it encodes it again; an address is left as written.
 *
 * @param {string} src
 */
function key(src) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return src;
  try {
    return decodeURI(src);
  } catch {
    return src;
  }
}

/** @param {string} tag @param {string} name */
function attr(tag, name) {
  const match = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag);
  return match ? decode(match[1]) : '';
}

/** What `marked` escapes in an attribute or a text node, read back. */
export function decode(text) {
  return String(text ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** For an attribute value or a text node. */
export function escape(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
