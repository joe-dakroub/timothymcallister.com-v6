// Markdown, in one place.
//
// The old repo had two renderers that were supposed to agree: `marked` in the
// build, and a 78-line reimplementation in the admin's preview tab
// (`_app.js:196-274`). They disagreed, quietly, on anything either author had not
// thought about. The CMS now previews through the same function the site renders
// with, so there is nothing left to disagree.

import { marked } from 'marked';

marked.setOptions({
  // The old build set this, and the content was written expecting it: a single
  // newline inside a paragraph is a line break, which is how the performance
  // notes and several quotes are laid out.
  breaks: true,
  gfm: true,
});

/**
 * @param {string} source
 * @returns {string} HTML, from content this site's owner wrote
 */
export function render(source) {
  return marked.parse(String(source ?? ''), { async: false });
}

/** One line of it, for a list cell or a search result. */
export function excerpt(source, length = 160) {
  const text = String(source ?? '')
    .replace(/^---\n[\s\S]*?\n---\n?/, '')
    .replace(/[#>*_`[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
