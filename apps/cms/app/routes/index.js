// The CMS opens on the page tree. Pages is what an editor came to do, and the
// dashboard's list of counts says what the sidebar already says — one link
// further from the work than the sidebar is.
//
// A `.js` route rather than a page: there is nothing to render, and a loader
// that always returns a `Response` leaves a template that can never be seen.
// The dashboard itself is still at `/dashboard`, which is where the rebuild
// button lives; the sidebar's footer links to it.
export const GET = ({ url }) => Response.redirect(new URL('/pages', url), 302);
