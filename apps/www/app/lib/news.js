// A news entry's body, with its pictures, videos, sounds and files drawn.
//
// The CMS writes a file from the media library as markdown's
// `![description](key "caption")`, and a YouTube video as its address alone on
// its line (`embeds` in `@tmc/content/embeds`). Here each library file is drawn
// as what it is (`kindOf`): a picture a resized, lazy image; a sound or a
// video the browser's own player, which fetches nothing until it is played;
// a PDF a link to it. A YouTube video is the facade a concerto page's video
// highlights use: YouTube's still, served from this site, and the player only
// once someone presses play.

import { embeds, escape, fileName, kindOf } from '@tmc/content/embeds';
import { video, withStills } from './blocks.js';
import { asset, describeLinks, image, prose, smartypants, srcset } from './site.js';

// The news column is 38rem at most (`.page-news > .container`), so 760 is a 2x
// screen at full width and 480 a phone.
const WIDTHS = [480, 760, 1140];
const SIZES = '(min-width: 42rem) 38rem, calc(100vw - 3rem)';

// YouTube's own play button, as the concerto pages draw it.
const PLAY = '<span class="video-play-icon" aria-hidden="true"><svg viewBox="0 0 68 48">'
  + '<path d="M66.52 7.74c-.78-2.93-2.49-5.41-5.42-6.19C55.79.13 34 0 34 0S12.21.13 6.9 1.55c-2.93.78-4.63 3.26-5.42 6.19C.06 13.05 0 24 0 24s.06 10.95 1.48 16.26c.78 2.93 2.49 5.41 5.42 6.19C12.21 47.87 34 48 34 48s21.79-.13 27.1-1.55c2.93-.78 4.64-3.26 5.42-6.19C67.94 34.95 68 24 68 24s-.06-10.95-1.48-16.26z" fill="#f00"/>'
  + '<path d="M45 24L27 14v20" fill="#fff"/></svg></span>';

/**
 * The whole body, for the news page.
 *
 * @param {string} source markdown
 * @param {string} title  the entry's, which names its links for a screen reader
 * @param {Drawing} [opts]
 * @returns {Promise<{ body: string, videos: number }>}
 */
export async function newsBody(source, title, { assets, eager = false } = {}) {
  /** @type {string[]} */
  const ids = [];
  let pictures = 0;
  // `embeds` before `describeLinks`: a bare address is found as a link whose
  // text is the address, and the hidden context would be text inside it too.
  const drawn = describeLinks(embeds(prose(source ?? ''), {
    // Only the first picture of the first entry can be in the first screen,
    // and a lazy image there is fetched late.
    image: (picture) => figure(described(picture, assets), SIZES, eager && kindOf(picture.src) === 'image' && pictures++ === 0),
    // A marker for now: a video's still and its name are asked of YouTube, which
    // `embeds` cannot wait for.
    video: (id) => `<!--video:${ids.push(id) - 1}-->`,
  }), title);
  if (!ids.length) return { body: drawn, videos: 0 };

  const clips = ids.map((id) => video(`https://www.youtube-nocookie.com/embed/${id}`));
  // One group per video, so a lone clip YouTube does not name is "Video
  // highlight", not "Video highlight 1 of 1".
  await withStills(clips.map((clip) => ({ videos: [clip] })));
  return {
    body: drawn.replace(/<!--video:(\d+)-->/g, (_, i) => facade(clips[Number(i)])),
    videos: clips.length,
  };
}

// The home page's Recent News column: a third of the container from 64em, the
// screen less its gutters below that.
const TEASER_SIZES = '(min-width: 64em) 26rem, calc(100vw - 4rem)';

/**
 * @typedef {object} Drawing
 * @property {Map<string, { alt?: string | null }>} [assets] the media library's
 *   rows, whose alt text describes a picture the markdown left undescribed
 * @property {boolean} [eager] the entry is the first on the page, so its first
 *   picture may be in the first screen
 */

/**
 * A picture with no description in the markdown takes the one the media
 * library holds for the file, so `![](key)` is not read as decorative when
 * the file was described where it was uploaded.
 *
 * @param {import('@tmc/content/embeds').Picture} picture
 * @param {Drawing['assets']} assets
 */
const described = (picture, assets) =>
  picture.alt.trim() ? picture : { ...picture, alt: assets?.get(picture.src)?.alt?.trim() ?? '' };

/**
 * An entry as the home page's rotator shows it: the text without its pictures
 * and videos, and the first of them on its own. The rotator clamps the text to
 * a few lines, so one picture or video is what it has room for; the rest are
 * on the news page.
 *
 * @param {string} source
 * @param {string} title
 * @param {Drawing} [opts]
 * @returns {Promise<{ body: string, media: string }>}
 */
export async function newsTeaser(source, title, { assets } = {}) {
  /** @type {{ picture?: import('@tmc/content/embeds').Picture, id?: string } | null} */
  let first = null;
  const text = embeds(prose(source ?? ''), {
    // A picture or a video is shown; a sound or a file is not. A sound left
    // playing in an item the rotator has moved past would go on unseen.
    image: (picture) => {
      if (kindOf(picture.src) === 'image' || kindOf(picture.src) === 'video') first ??= { picture };
      return '';
    },
    video: (id) => {
      first ??= { id };
      return '';
    },
  });

  let media = '';
  if (first?.picture) media = figure(described(first.picture, assets), TEASER_SIZES);
  else if (first?.id) {
    const clip = video(`https://www.youtube-nocookie.com/embed/${first.id}`);
    await withStills([{ videos: [clip] }]);
    media = facade(clip, TEASER_SIZES);
  }
  return { body: describeLinks(text, title), media };
}

/**
 * @param {import('@tmc/content/embeds').Picture} picture
 * @param {string} [sizes]
 * @param {boolean} [eager]
 */
function figure({ src, alt, caption }, sizes = SIZES, eager = false) {
  if (!src) return '';
  const cap = caption ? `<figcaption>${smartypants(escape(caption))}</figcaption>` : '';
  const kind = kindOf(src);
  // A player is named by its description, then its caption, then its file:
  // a figure's caption names the figure, not the control inside it.
  const name = escape(alt || caption || fileName(src));

  if (kind === 'audio') {
    return '<figure class="news-embed news-audio">'
      + `<audio controls preload="none" src="${escape(asset(src))}" aria-label="${name}"></audio>`
      + (cap || (alt ? `<figcaption>${smartypants(escape(alt))}</figcaption>` : ''))
      + '</figure>';
  }
  if (kind === 'video') {
    return '<figure class="news-embed news-clip">'
      + `<video controls playsinline preload="none" src="${escape(asset(src))}" aria-label="${name}"></video>`
      + cap + '</figure>';
  }
  if (kind === 'file') {
    const type = (fileName(src).split('.').pop() ?? '').toUpperCase();
    return `<p class="news-embed news-file"><a href="${escape(asset(src))}">${smartypants(name)}</a>`
      + ` <span class="news-file-type">${escape(type)}</span></p>`;
  }

  const set = srcset(src, WIDTHS, { fit: 'scale-down' });
  const img = `<img src="${escape(image(src, { width: 760, fit: 'scale-down' }))}"`
    + (set ? ` srcset="${escape(set)}" sizes="${sizes}"` : '')
    + ` alt="${escape(alt)}"${eager ? '' : ' loading="lazy"'} decoding="async">`;
  // The caption gets the pass the prose around it had: it is text, and a
  // quote in it should curl as one in the paragraph above does.
  return `<figure class="news-embed news-image">${img}${cap}</figure>`;
}

/**
 * @param {ReturnType<typeof video>} clip
 * @param {string} [sizes]
 */
function facade(clip, sizes = SIZES) {
  const name = escape(clip.title);
  return '<figure class="news-embed news-video">'
    + `<button class="video-facade" type="button" data-video-id="${escape(clip.id)}" data-title="${name}" aria-label="Play video: ${name}">`
    + `<img src="${escape(clip.thumbnail)}"`
    + (clip.srcset ? ` srcset="${escape(clip.srcset)}" sizes="${sizes}"` : '')
    + ' alt="" loading="lazy" width="1280" height="720">'
    + PLAY
    + '</button></figure>';
}
