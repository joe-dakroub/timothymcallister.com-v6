// A concert, as the page needs it.
//
// The dates are parsed by hand rather than through `Date`. `2027-05-15 19:30` is
// a wall-clock time at the venue, and putting it through a `Date` makes it a
// moment in the build machine's timezone — which is how a 7:30 PM concert becomes
// 11:30 AM the same day on a server in another hemisphere.

import { describeLinks, inlineProse } from './site.js';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** @param {any} performance @param {string} today `YYYY-MM-DD` */
export function describe(performance, today) {
  const [date, time] = String(performance.date ?? '').split(/[ T]/);
  const [year, month, day] = date.split('-').map(Number);

  const latitude = performance.latitude ?? 0;
  const longitude = performance.longitude ?? 0;

  // A concert that has happened keeps its notes and loses its links. An event
  // or ticket page is taken down after the night: of sixty such links sampled
  // in September 2026, half were a 404 or a host that no longer answered. The
  // CMS keeps both fields; the site stops pointing at them the morning after,
  // when the nightly build runs.
  const upcoming = date >= today;
  const note = (value) => {
    const text = noteOrNull(value);
    return describeLinks(upcoming ? text : unlinked(text), performance.title);
  };

  return {
    slug: performance.slug,
    title: performance.title,
    datetime: performance.date,
    year: String(year ?? ''),
    month: SHORT_MONTHS[(month ?? 1) - 1] ?? '',
    day: String(day ?? ''),
    time: clockTime(time),
    upcoming,
    location: performance.location ?? '',
    latitude,
    longitude,
    // Whether there is a place to put a marker. A row without one carries no
    // `data-lat`, so the map script leaves it off the map.
    place: performance.latitude != null && performance.longitude != null,
    maps: performance.location
      ? `https://www.google.com/maps/place/${encodeURIComponent(performance.location)}/@${latitude},${longitude},17z`
      : '',
    // Several of these are not URLs at all — "$8 adults, $6 students and
    // seniors", or a phone number wrapped in a <p>. The old build put them
    // straight into `href` unescaped, so the markup broke out of the attribute
    // and the text landed in the page by accident. Here a value that is not a
    // link is shown as what it is.
    eventUrl: upcoming ? linkOrNull(performance.event_url) : '',
    eventNote: note(performance.event_url),
    ticketUrl: upcoming ? linkOrNull(performance.ticket_url) : '',
    ticketNote: note(performance.ticket_url),
    // The summary sits on one line inside the row, so it cannot be paragraphs.
    summary: describeLinks(inlineProse(performance.body ?? '').replace(/<\/p>\s*<p>/g, ' '), performance.title),
  };
}

const isUrl = (value) => /^https?:\/\//i.test(String(value ?? '').trim());

const linkOrNull = (value) => (isUrl(value) ? String(value).trim() : '');

/**
 * The same value when it is prose rather than a link.
 *
 * The markup is kept. Three of these read "Contact <a href=…>www.example.org</a>
 * for more information", and the old build's broken `href` made those links work
 * by accident — the attribute ended early and the anchor landed in the page.
 * Stripping the tags would have been the one thing that actually lost something.
 * It is the site owner's own writing, the same trust as every other body field.
 */
const noteOrNull = (value) =>
  (!value || isUrl(value) ? '' : String(value).replace(/\s+/g, ' ').trim());

/** A note's links as their text, for a concert that has happened. */
const unlinked = (html) => html.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');

function clockTime(time) {
  if (!time) return '';
  const [hour, minute] = time.split(':').map(Number);
  if (Number.isNaN(hour)) return '';

  const period = hour < 12 ? 'AM' : 'PM';
  return `${((hour + 11) % 12) + 1}:${String(minute ?? 0).padStart(2, '0')} ${period}`;
}

/** Every year that has a concert in it, newest first. */
export const years = (performances) =>
  [...new Set(performances.map((p) => String(p.date ?? '').slice(0, 4)))].filter(Boolean).sort().reverse();

/**
 * Today in Detroit, as `YYYY-MM-DD` — the day "upcoming" is measured from.
 *
 * Not `toISOString()`, which is UTC: a save at 9pm Eastern builds the site on
 * tomorrow's UTC date, and that evening's concert lost its tag hours early.
 * Fixed once per build by each caller, so a build that straddles midnight marks
 * every concert against the same day.
 */
export function siteToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Detroit', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}
