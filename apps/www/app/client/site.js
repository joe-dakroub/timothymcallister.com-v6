// Site chrome: menu open/close + page fade + rotating hero quotes.
// No dependencies; a module, so it runs once the document is parsed.

const $menu      = document.getElementById("menu")
const $menuOpen  = document.getElementById("menu-open")
const $menuClose = document.getElementById("menu-close")

import { pauseButton } from "./rotator.js"

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

// Page-transition crossfade now comes from the View Transitions API
// (see @view-transition in static/css/site.css). The unhandled-
// rejection swallow for AbortError / InvalidStateError lives inline
// in templates/_base.html so it's attached before the script-module
// boundary — moving it here means the rejection fires before the
// module evaluates and slips past the listener.

// ---------- Menu ----------

// The menu is a modal <dialog>. The browser traps focus inside it, makes the
// page behind it inert, closes it on Escape, and gives focus back to the
// button that opened it. `closedby="any"` adds a tap outside; where that is
// not supported, the click handler below does the same. Every way it closes
// reaches the `close` event, so that is where the button's state is reset.

/** @type {HTMLDialogElement|null} */
const $dialog = $menu instanceof HTMLDialogElement ? $menu : null

function openMenu() {
  if (!$dialog || $dialog.open) return
  $dialog.showModal()
  document.documentElement.classList.add("display-menu")
  $menuOpen?.setAttribute("aria-expanded", "true")
}

function closeMenu() {
  $dialog?.close()
}

if ($dialog) {
  $menuOpen?.addEventListener("click", openMenu)
  $menuClose?.addEventListener("click", closeMenu)

  $dialog.addEventListener("close", () => {
    document.documentElement.classList.remove("display-menu")
    $menuOpen?.setAttribute("aria-expanded", "false")
  })

  // A tap on the backdrop is a click on the dialog itself, outside its box.
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    $dialog.addEventListener("click", (e) => {
      if (e.target !== $dialog) return
      const box = $dialog.getBoundingClientRect()
      const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
      if (!inside) closeMenu()
    })
  }

  // Leaving the page with the menu open: close it at once, with no slide, so
  // the view transition's snapshot — taken after `pageswap` — and a page
  // restored from the back/forward cache both show it closed.
  const closeNow = () => {
    if (!$dialog.open) return
    $dialog.style.transition = "none"
    closeMenu()
  }
  window.addEventListener("pageswap", closeNow)
  window.addEventListener("pagehide", closeNow)
  window.addEventListener("pageshow", () => $dialog.style.removeProperty("transition"))
}

// ---------- Header scrolled state ----------

// Once the page scrolls past a small threshold, `scrolled` fades the logo
// out of the way and gives the menu button a backing (the v6 section of the
// stylesheet).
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

  // The markup shows the first; this is for a page restored from the cache.
  quotes[0].classList.add("is-active")
  // Nothing to rotate with a lone quote; WCAG 2.2.2 also pins it for
  // reduced-motion users.
  if (quotes.length === 1 || reduceMotion.matches) return

  const intervalMs = 8000
  let timerId = null
  // Held while the Pause button says so, and while focus is in the hero, so a
  // keyboard user is not reading a quote as it goes. Not on hover: the hero
  // fills the first screen, and a resting pointer would stop it for good.
  let paused = false
  let focused = false
  const held = () => paused || focused || document.hidden

  function step() {
    timerId = null
    if (held()) return
    const next = (i + 1) % quotes.length
    fit(quotes[next])
    quotes[i].classList.remove("is-active")
    i = next
    quotes[i].classList.add("is-active")
    timerId = setTimeout(step, intervalMs)
  }
  function resume() {
    if (timerId || held()) return
    timerId = setTimeout(step, intervalMs)
  }
  resume()

  pauseButton(hero, "quotes", (value) => { paused = value; resume() })
  hero.addEventListener("focusin", () => { focused = true })
  hero.addEventListener("focusout", (e) => {
    if (e.relatedTarget instanceof Node && hero.contains(e.relatedTarget)) return
    focused = false
    resume()
  })

  // Resume when the user returns to the tab.
  document.addEventListener("visibilitychange", resume)

  // pagehide is the modern, reliable BFCache-compatible cleanup, and a page
  // the cache gives back picks up where it was.
  window.addEventListener("pagehide", () => {
    if (timerId) clearTimeout(timerId)
    timerId = null
  })
  window.addEventListener("pageshow", resume)
}

// ---------- Boot ----------

function onReady(fn) {
  if (document.readyState === "complete") fn()
  else window.addEventListener("load", fn, { once: true })
}

// Now, not on `load`: the first quote's backdrop is measured as soon as the
// module runs, which is after the hero is parsed, rather than after every
// image on the page. The measure is taken again once the fonts have arrived,
// since the quote rewraps when they do.
rotateHeroQuotes()
document.fonts?.ready.then(() => {
  const active = document.querySelector("#hero .quote.is-active")
  if (active instanceof HTMLElement) document.getElementById("hero")?.style.setProperty("--quote-h", `${active.offsetHeight}px`)
})
onReady(wireNavGroups)
