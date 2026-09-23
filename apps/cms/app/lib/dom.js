// The two casts an element's `connected` block needs, written once.
//
// `<script element>` is a real module and is type checked — which the old
// `<script>` body was not, because it ran with four names tsc had no way to know
// about. What the checker now says, correctly, is that `event.target` is an
// `EventTarget` and may be null: an event can be fired at anything. Every
// listener in this app is on an element and hears about elements, so the answer
// is one narrowing helper rather than the same cast at forty call sites.
//
// A `querySelector` result is cast where it is read instead, because the type it
// should be — `HTMLInputElement`, `HTMLDialogElement` — is different every time
// and is a fact about that element's own markup.
//
// Browser only. Nothing here is imported by a loader.

/**
 * The nearest ancestor of an event's target that matches, or null.
 *
 * @param {Event} event
 * @param {string} selector
 * @returns {HTMLElement|null}
 */
export const closest = (event, selector) =>
  /** @type {HTMLElement|null} */ (/** @type {Element} */ (event.target).closest(selector));

/**
 * An event's target, as the element it is.
 *
 * @param {Event} event
 * @returns {HTMLElement}
 */
export const target = (event) => /** @type {HTMLElement} */ (event.target);
