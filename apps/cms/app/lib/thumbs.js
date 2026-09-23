// What to draw when there is no thumbnail, and what to do when one fails.
//
// Browser only. Nothing here is imported by a loader.

/** One mark per kind, the same three the admin this replaces drew. */
export const GLYPH = {
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m3 17 5-4 4 3 3-2 6 5"/></svg>`,
  audio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>`,
  video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4-2.5Z" fill="currentColor"/></svg>`,
  file: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
};

/** @param {string} key */
export const glyphFor = (key) =>
  /\.(mp3|wav|m4a|ogg)$/i.test(key) ? GLYPH.audio
    : /\.(mp4|mov)$/i.test(key) ? GLYPH.video
      : GLYPH.file;

/**
 * Swap a thumbnail that will not load for the glyph.
 *
 * A file can be named `.jpeg`, be served as `image/jpeg`, and be a TIFF — two in
 * this bucket are. The resizer refuses those with a 415 and the tile came out as
 * a browser's broken-image icon, which says nothing about why. The admin this
 * replaces did the same swap through an inline `onerror`.
 *
 * `error` does not bubble, so this listens in the capture phase: one listener
 * for a grid of any size, including one swapped in later.
 *
 * @param {HTMLElement} root
 * @param {AbortSignal} signal
 */
export function fallbackThumbnails(root, signal) {
  root.addEventListener(
    'error',
    (event) => {
      const img = /** @type {HTMLElement} */ (event.target);
      if (!(img instanceof HTMLImageElement)) return;

      const slot = img.closest('.media-gallery-thumb, .media-gallery-thumb-cell, .media-widget-thumb');
      if (!slot) return;

      const glyph = document.createElement('span');
      glyph.className = 'media-widget-glyph';
      glyph.dataset.kind = 'image';
      glyph.title = 'This file is not an image the browser can show.';
      glyph.innerHTML = GLYPH.image;
      img.replaceWith(glyph);
    },
    { capture: true, signal },
  );
}
