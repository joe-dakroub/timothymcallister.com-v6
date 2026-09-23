// A contact, as the h-card the stylesheet knows.
//
// One shape for both places a contact appears — the cards on `/contact/` and the
// Booking Information block on every concerto offering — because the markup is
// the same `<dl class="vcard">` in both and the rules that style it are
// surface-agnostic on purpose. Two shapes meant two chances to drift, and the
// booking block had already drifted into classes the stylesheet has never heard
// of.

import { smartypants } from './site.js';

/** @param {any} contact */
export function vcard(contact) {
  return {
    slug: contact.slug,
    title: contact.title,
    name: contact.name ? smartypants(contact.name) : '',
    position: contact.position ?? '',
    organization: contact.organization ?? '',
    unit: contact.unit ?? '',
    address_1: contact.address_1 ?? '',
    address_2: contact.address_2 ?? '',
    city: contact.city ?? '',
    state: contact.state ?? '',
    zip: contact.zip_code ?? '',
    email: contact.email ?? '',
    // The logos are icons, not content images: they are in `app/icons/` and the
    // build compiles them into `/icons.svg` with everything else. The stored
    // path is a file name, so the symbol id is that name without its extension.
    logo: iconName(contact.image),
    logoLabel: contact.organization || contact.title,
  };
}

/** @param {string|null|undefined} path */
const iconName = (path) => String(path ?? '').split('/').pop()?.replace(/\.svg$/, '') ?? '';
