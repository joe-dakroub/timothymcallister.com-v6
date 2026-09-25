// Home page — rotating "Latest news" panels.
// Respects prefers-reduced-motion, pauses when the tab is hidden or on its
// Pause button, cleans up on pagehide.

import { rotator as startRotator } from "./rotator.js";

// Overlay mode: at md+ the cards stack on top of each other and only
// .is-active is visible. Below md, all cards render in a flow stack
// and remain focusable — so `inert` only applies in overlay mode.
const overlayQuery = window.matchMedia("(min-width: 48em)");

// Rotator body is a preview clipped by CSS line-clamp — full content
// (with all links) lives on /news/. Drop every body link out of the
// tab order so keyboard users tab between the heading and the "More"
// link only, never to a link that's hidden behind the line-clamp.
function muteProseLinks() {
  const links = document.querySelectorAll(
    "#latest-news .news-article .prose a",
  );
  for (const a of links) a.setAttribute("tabindex", "-1");
}

// `inert` alone takes a hidden article out of the Tab order and away from a
// screen reader. It used to stamp `tabindex="-1"` on every link as well and
// take it off again when an article came back, which took off the one
// `muteProseLinks` had set: the showing article's body links, clamped out of
// sight, were back in the Tab order.
function syncInert(items) {
  const overlay = overlayQuery.matches;
  for (const el of items) {
    el.inert = overlay && !el.classList.contains("is-active");
  }
}

// Updates the "<i> of <n>" counter in the section header. Idempotent;
// no-op if the counter element isn't rendered (older builds).
function updateRotatorIndex(index) {
  const el = document.querySelector("[data-rotator-index]");
  if (el) el.textContent = String(index + 1);
}

function toggleNews() {
  const activeClass = "is-active";
  const rotator = document.getElementById("latest-news");
  const items = document.querySelectorAll("#latest-news .news-article");
  muteProseLinks();
  if (!rotator || items.length <= 1) return;

  let index = 0;
  items[index].classList.add(activeClass);
  updateRotatorIndex(index);
  syncInert(items);
  overlayQuery.addEventListener("change", () => syncInert(items));

  // In the "1 of N" counter's row, which shows only where the articles are
  // stacked into one — on a phone they are a list, read in order.
  const count = document.querySelector("[data-rotator-count]");
  startRotator({
    root: rotator.closest(".recent-news") ?? rotator,
    count: items.length,
    intervalMs: 7000,
    what: "news",
    one: "Article",
    describe: (n) => items[n].querySelector("h3")?.textContent?.trim() ?? "",
    show(next) {
      items[index].classList.remove(activeClass);
      index = next;
      items[index].classList.add(activeClass);
      updateRotatorIndex(index);
      syncInert(items);
    },
    mount(controls) {
      if (count) count.append(controls);
      else rotator.before(controls);
    },
  });
}

// DOMContentLoaded fires before images finish loading so inert is
// applied to hidden rotator items before a fast keyboard user can
// tab through them.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", toggleNews, { once: true });
} else {
  toggleNews();
}
