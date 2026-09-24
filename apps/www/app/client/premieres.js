// Premieres page — highlight the jumplist link whose year-group is
// currently in view. IntersectionObserver tracks each group; the
// link to the most-visible group gets `.is-current`.

const groups   = document.querySelectorAll(".premiere-group[id]")
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
const jumpLinks = new Map()
for (const link of document.querySelectorAll(".premiere-jumplist a[href^='#year-']")) {
  jumpLinks.set(link.getAttribute("href").slice(1), link)
}
if (groups.length && jumpLinks.size) {
  const ratios = new WeakMap()

  // Mobile jumplist scrolls horizontally; keep the active chip in view.
  function keepCurrentVisible(link) {
    const list = link.parentElement?.parentElement   // <ol> wrapping each <li><a>
    if (!list || list.scrollWidth <= list.clientWidth) return
    const linkRect = link.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    if (linkRect.left >= listRect.left && linkRect.right <= listRect.right) return
    const target = link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2
    list.scrollTo({ left: Math.max(0, target), behavior: reduceMotion.matches ? "instant" : "smooth" })
  }

  let lastBestId = null
  function paintCurrent() {
    // When scrolled to the very bottom of the page, the trailing
    // year groups can't be pushed into the activation band — there's
    // no more content below to scroll them up there. Force the last
    // group to highlight in that case so 1990/1992 don't get stuck.
    const scrollMax = document.documentElement.scrollHeight - window.innerHeight
    const atBottom = window.scrollY >= scrollMax - 4
    let best = null
    if (atBottom) {
      best = groups[groups.length - 1]
    } else {
      let bestRatio = 0
      for (const group of groups) {
        const r = ratios.get(group) ?? 0
        if (r > bestRatio) { best = group; bestRatio = r }
      }
      // Fallback when no group sits in the activation band yet
      // (typical on initial load before the user has scrolled): pick
      // the topmost group whose top edge has crossed the threshold,
      // defaulting to the first group.
      if (!best) {
        const threshold = window.innerHeight * 0.4
        for (const group of groups) {
          if (group.getBoundingClientRect().top <= threshold) best = group
          else break
        }
        best = best ?? groups[0]
      }
    }
    for (const link of jumpLinks.values()) {
      link.classList.remove("is-current")
      link.removeAttribute("aria-current")
    }
    if (!best) { lastBestId = null; return }
    const link = jumpLinks.get(best.id)
    if (!link) return
    link.classList.add("is-current")
    // The state a screen reader hears, not only the colour.
    link.setAttribute("aria-current", "true")
    if (best.id !== lastBestId) {
      lastBestId = best.id
      keepCurrentVisible(link)
    }
  }

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0)
    }
    paintCurrent()
  }, {
    // Anchor activation to the upper third of the viewport so a year
    // becomes "current" as its heading crosses into the reading zone.
    rootMargin: "-10% 0px -60% 0px",
    threshold: [0, 0.25, 0.5, 0.75, 1],
  })
  for (const group of groups) io.observe(group)

  // Paint once on load so the fallback runs immediately — the
  // observer's first callback can lag perceptibly otherwise.
  paintCurrent()

  // Also paint on scroll so the "at bottom of page" branch fires
  // even when no IntersectionObserver threshold is crossed (the
  // trailing year groups don't reach the activation band).
  let scrollTick = false
  window.addEventListener("scroll", () => {
    if (scrollTick) return
    scrollTick = true
    requestAnimationFrame(() => {
      scrollTick = false
      paintCurrent()
    })
  }, { passive: true })
}
