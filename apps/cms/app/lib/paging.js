// One pagination, for the two places that have one.
//
// The collection lists and the media gallery had grown different controls — the
// lists numbered their pages and the gallery had Previous/Next and three size
// buttons, with sizes of 24, 48 and 96 against the lists' 25. The admin this
// replaces had one shape for both, and the ported stylesheet still describes it:
// `.pagination-info`, `.pagination-pages`, and a `<select>` under
// `.pagination-size`.

/** What the size control offers, and the first is the default. */
export const PAGE_SIZES = [25, 50, 75, 100];

/** @param {string|null} asked */
export const pageSize = (asked) =>
  (PAGE_SIZES.includes(Number(asked)) ? Number(asked) : PAGE_SIZES[0]);

/**
 * The page numbers to draw, with `0` standing for a gap.
 *
 * Seven or fewer are all shown. Past that it is the first, the last, and the one
 * either side of where you are — a row of ninety-six buttons is not a control.
 *
 * @param {number} page
 * @param {number} pages
 */
export function pageWindow(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);

  const around = [page - 1, page, page + 1].filter((n) => n > 1 && n < pages);
  const out = [1, ...around, pages];
  return out.flatMap((n, i) => (i > 0 && n - out[i - 1] > 1 ? [0, n] : [n]));
}

/**
 * The model the markup below reads: where you are, the numbers to draw, and the
 * sizes to offer — each already a URL, because a template expression cannot hold
 * an object literal.
 *
 * @param {{ page: number, pages: number, size: number, total: number }} rows
 * @param {(changes: Record<string, string>) => string} link
 * @param {{ name: string, value: string }[]} [keep]  hidden fields for the size form
 */
export function paging(rows, link, keep = []) {
  const from = rows.total ? (rows.page - 1) * rows.size + 1 : 0;

  return {
    show: rows.total > PAGE_SIZES[0] || rows.pages > 1,
    from,
    to: Math.min(rows.page * rows.size, rows.total),
    total: rows.total,
    previous: rows.page > 1 ? link({ page: String(rows.page - 1) }) : '',
    next: rows.page < rows.pages ? link({ page: String(rows.page + 1) }) : '',
    numbers: pageWindow(rows.page, rows.pages).map((n) => ({
      n,
      gap: n === 0,
      active: n === rows.page,
      href: n ? link({ page: String(n) }) : '',
    })),
    sizes: PAGE_SIZES.map((n) => ({ n, active: n === rows.size })),
    // What the size form has to carry so choosing one keeps where you are.
    // Changing the size returns to page one: page 9 of 25-at-a-time is not
    // page 9 of 100.
    keep,
  };
}
