// A release, as a card.

import { asset, describeLinks, image, prose, srcset } from './site.js';

/**
 * @param {any} recording
 * @param {{ truncate?: boolean, surface?: 'light' | 'dark' }} [opts]
 */
export function card(recording, opts = {}) {
  // The body is truncated as markdown, not as rendered HTML: cutting the HTML
  // would leave an unclosed paragraph, and the "More" link is appended after.
  const body = opts.truncate && (recording.body ?? '').length > 220
    ? `${recording.body.slice(0, 220).trimEnd()}…`
    : recording.body ?? '';

  const content = describeLinks(prose(body), recording.title);
  const sample = recording.album_audio_sample ? asset(recording.album_audio_sample) : '';

  return {
    slug: recording.slug,
    title: recording.title,
    surface: opts.surface === 'light' ? 'light' : '',
    // `scale-down` with only a width, so the cover keeps its own proportions:
    // the older releases are CD-case ratios, not the square of the streaming era.
    artwork: image(recording.album_artwork, { width: 800, fit: 'scale-down' }),
    // A cover is drawn 376px wide at most, so a phone or a 1x screen takes 400.
    // 480 and 640 are the steps a 1.5x or 1.75x screen needs: between 400 and
    // 800 it took 800, a 159 KB cover where 640 would do.
    artworkSet: srcset(recording.album_artwork, [400, 480, 640, 800], { fit: 'scale-down' }),
    body: content,
    sample,
    // Every release gets a link to its producer, unless the prose already ends
    // in one — two affordances in a row read as a mistake.
    more: recording.producer_url && !endsWithLink(content) ? recording.producer_url : '',
    eyebrow: [recording.producer?.title, String(recording.date ?? '').slice(0, 4),
      recording.catalog_number ? `Catalog ${recording.catalog_number}` : '']
      .filter(Boolean)
      .join(' · '),
  };
}

const endsWithLink = (html) =>
  /<\/a>[\s.,!?…"”]*<\/p>\s*$/.test(html) || /<\/a>[\s.,!?…"”]*$/.test(html);
