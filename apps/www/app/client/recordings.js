// Recordings page — swap the hero background as the user scrolls
// through the list. Instant swap; the blur class is the only
// visual treatment.

const $hero       = document.getElementById("hero")
const $recordings = document.querySelectorAll("li[data-image]")

const HERO_BLUR    = "is-blurred"
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

// Skip the IO writes when the active image hasn't actually changed.
// "" means "let CSS pick" — the per-page <style> block in <head>
// drives the responsive default via media queries.
let activeImage = ""

function setHeroImage(rawUrl) {
  if (!$hero) return
  if (!rawUrl) {
    if (activeImage === "") return
    activeImage = ""
    $hero.style.removeProperty("background-image")
    $hero.style.removeProperty("--hero-image")
    return
  }
  if (rawUrl === activeImage) return
  activeImage = rawUrl
  $hero.style.setProperty("--hero-image", `url("${CSS.escape(rawUrl)}")`)
  $hero.style.backgroundImage = "var(--hero-image)"
}

// IO fires a separate callback per threshold crossing, so a batch
// often only contains one entry. Keep a running ratio map and pick
// the most-visible card across all observed items, otherwise each
// crossing flips the hero back and forth between adjacent cards.
const ratios = new WeakMap()

const itemObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0)
  }
  let target = null
  let bestRatio = 0
  for (const $item of $recordings) {
    const ratio = ratios.get($item) ?? 0
    if (ratio > bestRatio) {
      target = $item
      bestRatio = ratio
    }
  }
  if (!target) return
  if (!reduceMotion.matches) $hero?.classList.add(HERO_BLUR)
  setHeroImage(target.dataset.image)
}, { threshold: [0.25, 0.5, 0.75] })

for (const $item of $recordings) itemObserver.observe($item)

// Reset the hero to its default image (and drop the blur) when the
// page scrolls back near the top. Sentinel IO instead of a per-frame
// scroll listener: a 1px line at the top of the document. When that
// line is in view, the user is near the top.
const $topSentinel = document.createElement("div")
$topSentinel.style.cssText = "position:absolute;top:64px;left:0;width:1px;height:1px;pointer-events:none"
document.body.prepend($topSentinel)

const topObserver = new IntersectionObserver(([entry]) => {
  // Whenever the sentinel is in view we're near the top — restore
  // the default hero image and bring the site header back. Once it
  // scrolls out, the recordings are in focus so the header hides.
  const atTop = !!entry?.isIntersecting
  document.documentElement.classList.toggle("hide-site-header", !atTop)
  if (!atTop) return
  setHeroImage(null)
  $hero?.classList.remove(HERO_BLUR)
}, { threshold: 0 })
topObserver.observe($topSentinel)

// On a screen with room for it, every cover sits fixed at the middle of the
// screen and only the current one shows (the v6 section of the stylesheet).
// Tab still reaches each cover's play button in order, and a focused button
// on a hidden cover would be a focus ring nobody can see. Its row is brought
// to the middle instead, which is what makes its cover the one shown.
document.addEventListener("focusin", (event) => {
  const art = event.target instanceof Element ? event.target.closest(".cover-art") : null
  if (!art || getComputedStyle(art).position !== "fixed") return
  art.closest(".recording-item")?.scrollIntoView({
    block: "center",
    behavior: reduceMotion.matches ? "auto" : "smooth",
  })
})
