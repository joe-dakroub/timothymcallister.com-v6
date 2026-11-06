// A news entry's body, with its pictures and videos drawn.
//
// The CMS writes a picture as markdown's `![alt](key "caption")` and a video as
// a YouTube address alone on its line (`embeds` in `@tmc/content/embeds`). Here
// a picture becomes a resized, lazy image in a `<figure>`, and a video the same
// facade a concerto page's video highlights use: YouTube's still, served from
// this site, and the player only once someone presses play.

import { embeds, escape, withoutEmbeds } from '@tmc/content/embeds';
import { video, withStills } from './blocks.js';
import { describeLinks, image, prose, smartypants, srcset } from './site.js';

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
 * @returns {Promise<{ body: string, videos: number }>}
 */
export async function newsBody(source, title) {
  /** @type {string[]} */
  const ids = [];
  // `embeds` before `describeLinks`: a bare address is found as a link whose
  // text is the address, and the hidden context would be text inside it too.
  const drawn = describeLinks(embeds(prose(source ?? ''), {
    image: figure,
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

/**
 * The body as text alone, for the home page's rotator: it shows four lines,
 * and a picture there would be all four.
 *
 * @param {string} source
 * @param {string} title
 */
export const newsExcerpt = (source, title) => describeLinks(withoutEmbeds(prose(source ?? '')), title);

/** @param {import('@tmc/content/embeds').Picture} picture */
function figure({ src, alt, caption }) {
  if (!src) return '';
  const set = srcset(src, WIDTHS, { fit: 'scale-down' });
  const img = `<img src="${escape(image(src, { width: 760, fit: 'scale-down' }))}"`
    + (set ? ` srcset="${escape(set)}" sizes="${SIZES}"` : '')
    + ` alt="${escape(alt)}" loading="lazy" decoding="async">`;
  // The caption gets the pass the prose around it had: it is text, and a
  // quote in it should curl as one in the paragraph above does.
  const cap = caption ? `<figcaption>${smartypants(escape(caption))}</figcaption>` : '';
  return `<figure class="news-embed news-image">${img}${cap}</figure>`;
}

/** @param {ReturnType<typeof video>} clip */
function facade(clip) {
  const name = escape(clip.title);
  return '<figure class="news-embed news-video">'
    + `<button class="video-facade" type="button" data-video-id="${escape(clip.id)}" data-title="${name}" aria-label="Play video: ${name}">`
    + `<img src="${escape(clip.thumbnail)}"`
    + (clip.srcset ? ` srcset="${escape(clip.srcset)}" sizes="${SIZES}"` : '')
    + ' alt="" loading="lazy" width="1280" height="720">'
    + PLAY
    + '</button></figure>';
}
