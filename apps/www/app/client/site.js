// Site chrome: menu open/close + page fade + rotating hero quotes.
// No dependencies; runs on first paint.

const $menu      = document.getElementById("menu")
const $menuOpen  = document.getElementById("menu-open")
const $menuClose = document.getElementById("menu-close")

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

// Page-transition crossfade now comes from the View Transitions API
// (see @view-transition in static/css/site.css). The unhandled-
// rejection swallow for AbortError / InvalidStateError lives inline
// in templates/_base.html so it's attached before the script-module
// boundary — moving it here means the rejection fires before the
// module evaluates and slips past the listener.

// ---------- Menu (dialog pattern) ----------

let lastFocus = null

function openMenu() {
  if (!$menu) return
  lastFocus = document.activeElement
  document.documentElement.classList.add("display-menu")
  $menu.setAttribute("aria-hidden", "false")
  $menu.removeAttribute("inert")
  if ($menuOpen) $menuOpen.setAttribute("aria-expanded", "true")
  if ($menuClose) $menuClose.focus()
}

function closeMenu() {
  if (!$menu) return
  document.documentElement.classList.remove("display-menu")
  $menu.setAttribute("aria-hidden", "true")
  $menu.setAttribute("inert", "")
  if ($menuOpen) $menuOpen.setAttribute("aria-expanded", "false")
  const target = lastFocus instanceof HTMLElement ? lastFocus : $menuOpen
  target?.focus()
}

function isMenuOpen() {
  return document.documentElement.classList.contains("display-menu")
}

function focusables(container) {
  return Array.from(container.querySelectorAll(
    'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input, select, textarea',
  )).filter((el) => !el.hasAttribute("hidden") && el.offsetParent !== null)
}

if ($menuOpen)  $menuOpen.addEventListener("click", openMenu)
if ($menuClose) $menuClose.addEventListener("click", closeMenu)

// Close the menu before navigating away so view-transition snapshots
// (and BFCache restores) don't flash the drawer on the back nav.
window.addEventListener("pagehide", () => {
  document.documentElement.classList.remove("display-menu")
})

if ($menu) {
  // Esc closes, Tab is trapped while open.
  document.addEventListener("keydown", (e) => {
    if (!isMenuOpen()) return
    if (e.key === "Escape") { e.preventDefault(); closeMenu(); return }
    if (e.key !== "Tab") return
    const items = focusables($menu)
    if (items.length === 0) return
    const first = items[0]
    const last  = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus()
    }
  })

  // Tap-outside closes the drawer. Pointerdown (not click) so it
  // fires before any link inside the drawer can navigate, and so
  // it catches taps without waiting for the synthetic click delay.
  document.addEventListener("pointerdown", (e) => {
    if (!isMenuOpen()) return
    if (e.target instanceof Node && $menu.contains(e.target)) return
    if (e.target === $menuOpen || $menuOpen?.contains(e.target)) return
    closeMenu()
  })
}

// ---------- Header scrolled state ----------

// Site header is transparent at the top of the page so it floats over
// the hero photo. Once the user scrolls past a small threshold the
// `scrolled` class flips it to page-bg so content underneath doesn't
// bleed through.
const SCROLL_THRESHOLD = 8
function updateScrolled() {
  document.documentElement.classList.toggle(
    "scrolled",
    window.scrollY > SCROLL_THRESHOLD,
  )
}
updateScrolled()
let scrolledTick = false
window.addEventListener("scroll", () => {
  if (scrolledTick) return
  scrolledTick = true
  requestAnimationFrame(() => {
    scrolledTick = false
    updateScrolled()
  })
}, { passive: true })

// ---------- Footer reveal on scroll ----------

// Footer is fixed at bottom and hidden by default (CSS: translateY 100%).
// A sentinel pinned to the bottom edge of .site-main fires an IO
// callback when the user scrolls near the end; toggling
// html.footer-revealed slides it into view. Negative bottom rootMargin
// gives a small lead-in so the footer is already animating up by the
// time the user reaches the last content.
function setupFooterReveal() {
  const main = document.querySelector(".site-main")
  if (!main) return

  const sentinel = document.createElement("div")
  sentinel.setAttribute("aria-hidden", "true")
  sentinel.style.cssText =
    "position:absolute;left:0;right:0;bottom:0;height:1px;pointer-events:none"
  main.appendChild(sentinel)

  const io = new IntersectionObserver(([entry]) => {
    document.documentElement.classList.toggle(
      "footer-revealed",
      !!entry?.isIntersecting,
    )
  }, { rootMargin: "0px 0px 200px 0px" })
  io.observe(sentinel)
}

onReady(setupFooterReveal)

// ---------- Nav group slide-open ----------

// <details class="nav-group"> doesn't animate natively. Intercept the
// summary click and transition the inner <ul>'s block-size between 0
// and its natural height, then commit the [open] state.
const NAV_ANIM_MS = 260

function wireNavGroups() {
  for (const details of document.querySelectorAll(".nav-group")) {
    const summary = details.querySelector(":scope > summary")
    const list    = details.querySelector(":scope > ul")
    if (!summary || !list) continue

    summary.addEventListener("click", (e) => {
      if (reduceMotion.matches) return            // browser default toggle is fine
      e.preventDefault()
      e.stopPropagation()
      if (list._navTimer) {                       // mid-animation click reverses
        clearTimeout(list._navTimer)
        list._navTimer = null
      }

      const opening = !details.open

      // Inline styles drive the whole animation so there's no
      // CSS-class timing ambiguity. Cleanup happens on a timer rather
      // than transitionend so a missed event can't leave us stuck.
      list.style.overflow   = "hidden"
      list.style.transition = `block-size ${NAV_ANIM_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`

      if (opening) {
        details.open = true
        const target = list.scrollHeight + "px"
        list.style.blockSize = "0px"
        void list.offsetHeight                    // commit the 0 before transitioning
        list.style.blockSize = target
      } else {
        list.style.blockSize = list.scrollHeight + "px"
        void list.offsetHeight
        list.style.blockSize = "0px"
      }

      list._navTimer = setTimeout(() => {
        list._navTimer = null
        list.style.removeProperty("block-size")
        list.style.removeProperty("overflow")
        list.style.removeProperty("transition")
        if (!opening) details.open = false
      }, NAV_ANIM_MS + 20)
    })
  }
}

// ---------- Hero quote rotator ----------

function rotateHeroQuotes() {
  const hero = document.getElementById("hero")
  const quotes = document.querySelectorAll("#hero .quote")
  if (!hero || quotes.length === 0) return
  let i = 0

  // The backdrop under the quote is the hero's, sized by `--quote-h` (see the
  // v6 section of the stylesheet). Measured before the quote changes, so the
  // band eases to the new height while the quotes crossfade. A quote at
  // opacity 0 is still laid out, so its height is there to read.
  const fit = (quote) => hero.style.setProperty("--quote-h", `${quote.offsetHeight}px`)
  fit(quotes[0])
  hero.classList.add("has-quote")
  // The transition goes live a frame later, so the first size is not animated.
  requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add("scrim-live")))
  // A resize rewraps the quote; the band follows.
  new ResizeObserver(() => fit(quotes[i])).observe(hero)

  // Each quote is opacity:0 until .is-active, so always reveal the first.
  quotes[0].classList.add("is-active")
  // Nothing to rotate with a lone quote; WCAG 2.2.2 also pins it for
  // reduced-motion users.
  if (quotes.length === 1 || reduceMotion.matches) return

  const intervalMs = 8000
  let timerId = null

  function step() {
    if (document.hidden) { timerId = null; return }     // pause when tab is hidden
    const next = (i + 1) % quotes.length
    fit(quotes[next])
    quotes[i].classList.remove("is-active")
    i = next
    quotes[i].classList.add("is-active")
    timerId = setTimeout(step, intervalMs)
  }
  timerId = setTimeout(step, intervalMs)

  // Resume when the user returns to the tab.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || timerId) return
    timerId = setTimeout(step, intervalMs)
  })

  // pagehide is the modern, reliable BFCache-compatible cleanup.
  window.addEventListener("pagehide", () => {
    if (timerId) clearTimeout(timerId)
  }, { once: true })
}

// ---------- Boot ----------

function onReady(fn) {
  if (document.readyState === "complete") fn()
  else window.addEventListener("load", fn, { once: true })
}

onReady(rotateHeroQuotes)
onReady(wireNavGroups)
