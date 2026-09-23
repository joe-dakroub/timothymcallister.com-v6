// Home page — rotating "Latest news" panels.
// Respects prefers-reduced-motion, pauses when the tab is hidden,
// cleans up on pagehide.

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
// Overlay mode: at md+ the cards stack on top of each other and only
// .is-active is visible. Below md, all cards render in a flow stack
// and remain focusable — so `inert` only applies in overlay mode.
const overlayQuery = window.matchMedia("(min-width: 48em)");

// Selector matching every focusable element inside a rotator article.
const FOCUSABLE_SEL = 'a[href], button, [tabindex]:not([tabindex="-2"])';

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

function syncInert(items) {
  const overlay = overlayQuery.matches;
  for (const el of items) {
    const hidden = overlay && !el.classList.contains("is-active");
    if (hidden) {
      el.setAttribute("inert", "");
      // Belt-and-suspenders: stamp tabindex=-1 on every focusable
      // child so keyboard nav can't enter the article even on
      // browsers that under-honor inert + visibility: hidden.
      for (const f of el.querySelectorAll(FOCUSABLE_SEL)) {
        if (f.dataset.origTabindex === undefined) {
          f.dataset.origTabindex = f.getAttribute("tabindex") ?? "";
        }
        f.setAttribute("tabindex", "-1");
      }
    } else {
      el.removeAttribute("inert");
      // Restore original tabindex (usually absent → just remove the attr).
      for (const f of el.querySelectorAll(FOCUSABLE_SEL)) {
        const orig = f.dataset.origTabindex;
        if (orig === "" || orig === undefined) f.removeAttribute("tabindex");
        else f.setAttribute("tabindex", orig);
      }
    }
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
  const intervalMs = 7000;
  const rotator = document.getElementById("latest-news");
  const items = document.querySelectorAll("#latest-news .news-article");
  muteProseLinks();
  if (items.length <= 1) return;

  // Show the first one and stop — no rotation for reduced-motion users.
  if (reduceMotion.matches) {
    items[0].classList.add(activeClass);
    updateRotatorIndex(0);
    syncInert(items);
    overlayQuery.addEventListener("change", () => syncInert(items));
    return;
  }

  let index = 0;
  let timerId = null;

  items[index].classList.add(activeClass);
  updateRotatorIndex(index);
  syncInert(items);

  // Pause auto-rotation while keyboard focus is anywhere inside the
  // rotator so a tabbing user doesn't get pulled off mid-link. Resume
  // when focus leaves.
  function focusIsInside() {
    return !!(
      rotator &&
      document.activeElement &&
      rotator.contains(document.activeElement)
    );
  }

  function step() {
    if (document.hidden || focusIsInside()) {
      timerId = null;
      return;
    }
    items[index].classList.remove(activeClass);
    index = (index + 1) % items.length;
    items[index].classList.add(activeClass);
    updateRotatorIndex(index);
    syncInert(items);
    timerId = setTimeout(step, intervalMs);
  }
  timerId = setTimeout(step, intervalMs);

  overlayQuery.addEventListener("change", () => syncInert(items));

  document.addEventListener("visibilitychange", () => {
    if (document.hidden || timerId || focusIsInside()) return;
    timerId = setTimeout(step, intervalMs);
  });

  // Resume rotation when focus leaves the rotator.
  document.addEventListener("focusout", () => {
    if (timerId || document.hidden) return;
    // Defer so the new activeElement is in place before checking.
    setTimeout(() => {
      if (!focusIsInside() && !document.hidden && !timerId) {
        timerId = setTimeout(step, intervalMs);
      }
    }, 0);
  });

  window.addEventListener(
    "pagehide",
    () => {
      if (timerId) clearTimeout(timerId);
    },
    { once: true },
  );
}

// DOMContentLoaded fires before images finish loading so inert is
// applied to hidden rotator items before a fast keyboard user can
// tab through them.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", toggleNews, { once: true });
} else {
  toggleNews();
}

// ---------- Live excerpts: lazy duration probe ----------
// Fills each row's `.duration` span by reading audio metadata. Uses
// preload="metadata" so only the file header is fetched (not the full
// MP3). Defers via IntersectionObserver so rows below the fold don't
// trigger requests until they're near the viewport.

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function probeDuration(row) {
  const slot = row.querySelector("[data-duration]");
  if (!slot || slot.textContent) return;
  const url = row.dataset.url;
  if (!url) return;
  const probe = new Audio();
  probe.preload = "metadata";
  probe.src = url;
  probe.addEventListener(
    "loadedmetadata",
    () => {
      slot.textContent = formatDuration(probe.duration);
    },
    { once: true },
  );
  probe.addEventListener(
    "error",
    () => {
      /* leave the slot empty so :empty hides it */
    },
    { once: true },
  );
}

function bootDurationProbes() {
  const rows = document.querySelectorAll(".live-item[data-url]");
  if (rows.length === 0) return;
  if (typeof IntersectionObserver !== "function") {
    rows.forEach(probeDuration);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          probeDuration(entry.target);
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "200px 0px" },
  );
  rows.forEach((row) => io.observe(row));
}

window.addEventListener("load", bootDurationProbes, { once: true });
