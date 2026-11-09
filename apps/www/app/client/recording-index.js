// The recordings index: a column of small covers beside the list (a strip
// along the bottom on a narrow screen), each a link to its recording.
//
// The links work on their own. This adds four things:
//
//   - The magnifier. Under a mouse, the cover nearest the pointer grows and
//     its neighbours grow less, so a run of small covers can be read by
//     moving along it. A touch screen has no pointer to follow, and reduced
//     motion keeps every cover its own size.
//   - The name of the cover under the pointer or the focus, beside the column.
//   - The slider: a line between the index and the page, with a thumb that
//     says where in the index the column is scrolled. It lights while the
//     index or the page scrolls and fades when both stop. The thumb can be
//     dragged, and a press on the line moves it there.
//   - The cover of the recording on screen is marked, and the index scrolls
//     to keep it in view — unless the pointer or the focus is in the index,
//     which would move what someone is about to click.
//   - One Tab stop, not fifty-odd: the current cover takes the focus, and the
//     arrow keys, Home and End move it along the index, as the rotators do.

const nav = /** @type {HTMLElement|null} */ (document.querySelector(".recording-index"))
if (nav) wire(nav)

/** @param {HTMLElement} nav */
function wire(nav) {
  const list = /** @type {HTMLElement} */ (nav.querySelector(".recording-index-list"))
  const track = /** @type {HTMLElement} */ (nav.querySelector(".recording-index-track"))
  const tip = /** @type {HTMLElement} */ (nav.querySelector(".recording-index-tip"))
  const links = /** @type {HTMLAnchorElement[]} */ ([...list.querySelectorAll("a[data-slug]")])
  const bySlug = new Map(links.map((link) => [link.dataset.slug, link]))

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
  const mouse = window.matchMedia("(hover: hover) and (pointer: fine)")

  // The stylesheet decides the direction: a column at 64em and up, a row below.
  const vertical = () => getComputedStyle(list).flexDirection.startsWith("column")

  // A link's centre along the index, in the viewport, from its layout box:
  // `getBoundingClientRect` includes the scale the magnifier gave it, and
  // measuring a grown cover would move the centre it grew from.
  /** @param {HTMLElement} link */
  const centre = (link) => {
    const box = list.getBoundingClientRect()
    return vertical()
      ? box.top + link.offsetTop - list.scrollTop + link.offsetHeight / 2
      : box.left + link.offsetLeft - list.scrollLeft + link.offsetWidth / 2
  }

  // ------------------------------------------------------------ arriving

  // The index is fixed where it will be and unseen until the recordings
  // reach the screen: their list in the top two thirds of it. It goes again
  // once the list has scrolled away above.
  const shelf = document.querySelector(".recording-list")
  if (shelf) {
    new IntersectionObserver(([entry]) => {
      nav.toggleAttribute("data-away", !entry?.isIntersecting)
    }, { rootMargin: "0px 0px -35% 0px" }).observe(shelf)
  }

  // ------------------------------------------------------------- slider

  const drawThumb = () => {
    const down = vertical()
    const shown = down ? list.clientHeight : list.clientWidth
    const whole = down ? list.scrollHeight : list.scrollWidth
    const at = down ? list.scrollTop : list.scrollLeft
    const room = down ? track.clientHeight : track.clientWidth
    const size = whole > shown ? Math.max(24, (room * shown) / whole) : room
    const start = whole > shown ? ((room - size) * at) / (whole - shown) : 0
    nav.style.setProperty("--thumb-size", `${size}px`)
    nav.style.setProperty("--thumb-start", `${start}px`)
  }

  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let idle
  const light = () => {
    nav.toggleAttribute("data-scrolling", true)
    clearTimeout(idle)
    idle = setTimeout(() => nav.removeAttribute("data-scrolling"), 900)
  }

  list.addEventListener("scroll", () => {
    drawThumb()
    light()
    hideTip()
  }, { passive: true })
  window.addEventListener("scroll", light, { passive: true })
  new ResizeObserver(drawThumb).observe(list)
  drawThumb()

  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    const down = vertical()
    const range = down ? list.scrollHeight - list.clientHeight : list.scrollWidth - list.clientWidth
    if (range <= 0) return
    event.preventDefault()

    const box = track.getBoundingClientRect()
    const room = down ? box.height : box.width
    const size = parseFloat(nav.style.getPropertyValue("--thumb-size")) || room
    const start = parseFloat(nav.style.getPropertyValue("--thumb-start")) || 0
    /** @param {PointerEvent} e */
    const along = (e) => (down ? e.clientY - box.top : e.clientX - box.left)

    // Grabbed by the thumb, it keeps the place it was held; a press on the
    // line elsewhere brings the thumb's middle to the pointer.
    const held = along(event) - start
    const grip = held >= 0 && held <= size ? held : size / 2

    /** @param {PointerEvent} e */
    const move = (e) => {
      const ratio = Math.min(1, Math.max(0, (along(e) - grip) / Math.max(1, room - size)))
      if (down) list.scrollTop = ratio * range
      else list.scrollLeft = ratio * range
    }
    const stop = new AbortController()
    track.addEventListener("pointermove", move, { signal: stop.signal })
    track.addEventListener("pointerup", () => stop.abort(), { signal: stop.signal })
    track.addEventListener("pointercancel", () => stop.abort(), { signal: stop.signal })
    nav.toggleAttribute("data-dragging", true)
    stop.signal.addEventListener("abort", () => nav.removeAttribute("data-dragging"))
    move(event)
    // After the drag is set up: it throws for a pointer the browser is not
    // tracking, and a throw before that would stop the drag starting at all.
    track.setPointerCapture(event.pointerId)
  })

  // ------------------------------------------------------------ magnifier

  const MAX = 1.6
  // How far the swell reaches, in covers, either side of the pointer.
  const REACH = 2.5

  const rest = () => {
    for (const link of links) {
      link.style.removeProperty("scale")
      link.style.removeProperty("z-index")
    }
  }

  let frame = 0
  /** @type {PointerEvent|null} */
  let last = null
  list.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || !mouse.matches || reduceMotion.matches) return
    last = event
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!last) return
      const at = vertical() ? last.clientY : last.clientX
      const reach = REACH * (links[0]?.offsetHeight || 44)
      for (const link of links) {
        const near = Math.min(1, Math.abs(at - centre(link)) / reach)
        // A cosine bell: full size at the pointer, falling smoothly to none.
        const swell = (1 + Math.cos(Math.PI * near)) / 2
        if (swell <= 0.001) {
          link.style.removeProperty("scale")
          link.style.removeProperty("z-index")
        } else {
          link.style.scale = String(1 + (MAX - 1) * swell)
          link.style.zIndex = String(1 + Math.round(swell * 10))
        }
      }
    })
  })
  list.addEventListener("pointerleave", () => {
    last = null
    rest()
  })
  reduceMotion.addEventListener("change", rest)

  // ----------------------------------------------------------------- name

  /** @param {HTMLAnchorElement} link */
  const showTip = (link) => {
    tip.textContent = link.querySelector("img")?.alt ?? link.textContent?.trim() ?? ""
    const box = nav.getBoundingClientRect()
    if (vertical()) {
      tip.style.setProperty("--tip-at", `${centre(link) - box.top}px`)
    } else {
      // Kept on the screen: a cover near either end would push its name off it.
      const half = tip.offsetWidth / 2
      const x = Math.min(box.width - half - 8, Math.max(half + 8, centre(link) - box.left))
      tip.style.setProperty("--tip-at", `${x}px`)
    }
    nav.toggleAttribute("data-tip", true)
  }
  const hideTip = () => nav.removeAttribute("data-tip")

  list.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return
    const link = /** @type {HTMLElement} */ (event.target).closest("a")
    if (link) showTip(/** @type {HTMLAnchorElement} */ (link))
  })
  list.addEventListener("pointerleave", hideTip)
  list.addEventListener("focusin", (event) => {
    const link = /** @type {HTMLElement} */ (event.target).closest("a")
    if (link && link.matches(":focus-visible")) showTip(/** @type {HTMLAnchorElement} */ (link))
  })
  list.addEventListener("focusout", hideTip)
  // The name can sit over the page, so Escape takes it away (WCAG 1.4.13).
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.hasAttribute("data-tip")) hideTip()
  })

  // ------------------------------------------------- the current recording

  /** @type {HTMLAnchorElement|undefined} */
  let current

  // Whether someone is about to choose a cover: a mouse over the index, or
  // the keyboard in it. Not `:hover`, which a phone keeps on whatever was
  // tapped last — after one tap the strip stopped following the page. Not
  // any focus either: a tapped link keeps it.
  let pointing = false
  nav.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") pointing = true
  })
  nav.addEventListener("pointerleave", () => {
    pointing = false
  })
  const choosing = () => pointing || nav.matches(":has(:focus-visible)")

  // ------------------------------------------------------------- keyboard

  /** @param {HTMLAnchorElement} link */
  const rove = (link) => {
    for (const other of links) other.tabIndex = other === link ? 0 : -1
  }
  if (links[0]) rove(links[0])

  list.addEventListener("keydown", (event) => {
    const at = links.indexOf(/** @type {HTMLAnchorElement} */ (document.activeElement))
    if (at < 0) return
    const down = vertical()
    const step = {
      [down ? "ArrowDown" : "ArrowRight"]: 1,
      [down ? "ArrowUp" : "ArrowLeft"]: -1,
    }[event.key]
    let next = at
    if (step) next = Math.min(links.length - 1, Math.max(0, at + step))
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = links.length - 1
    else return
    event.preventDefault()
    rove(links[next])
    links[next].focus()
  })

  /** @param {HTMLAnchorElement|undefined} link */
  const mark = (link) => {
    if (!link || link === current) return
    current?.removeAttribute("aria-current")
    link.setAttribute("aria-current", "true")
    current = link
    // Tab comes back to the recording on screen, unless the focus is already
    // moving along the index.
    if (!nav.matches(":focus-within")) rove(link)

    if (!choosing()) center(link)
  }

  /** The index scrolled to put this cover in its middle. @param {HTMLAnchorElement} link */
  const center = (link) => {
    const down = vertical()
    const offset = down
      ? link.offsetTop - (list.clientHeight - link.offsetHeight) / 2
      : link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2
    list.scrollTo({
      [down ? "top" : "left"]: Math.max(0, offset),
      behavior: reduceMotion.matches ? "auto" : "smooth",
    })
  }

  // The site's footer is fixed too, and slides up over the bottom of the
  // screen at the end of the page — over the strip, or the foot of the
  // column, which hid the last covers. The index moves out of its way by the
  // footer's height (the stylesheet, under `html.footer-revealed`), and when
  // the column comes out shorter, the current cover is put back in its middle.
  const footer = document.querySelector(".site-footer")
  if (footer instanceof HTMLElement) {
    new ResizeObserver(() => {
      nav.style.setProperty("--footer-block", `${footer.offsetHeight}px`)
    }).observe(footer)
  }
  let tall = list.clientHeight
  new ResizeObserver(() => {
    const shorter = list.clientHeight < tall - 1
    tall = list.clientHeight
    if (shorter && current && !choosing()) center(current)
  }).observe(list)

  // The most visible recording is the current one. Each crossing reports only
  // the items that crossed, so the ratios are kept and compared across all.
  const items = [...document.querySelectorAll(".recording-list > .recording-item")]
  const ratios = new WeakMap()
  const watch = new IntersectionObserver((entries) => {
    for (const entry of entries) ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0)
    let best = null
    let most = 0
    for (const item of items) {
      const ratio = ratios.get(item) ?? 0
      if (ratio > most) {
        best = item
        most = ratio
      }
    }
    if (best) mark(bySlug.get(best.id))
  }, { threshold: [0, 0.25, 0.5, 0.75, 1] })
  for (const item of items) watch.observe(item)

  // A jump passes recordings whose covers have not loaded yet. Each holds a
  // square until it does, and three covers are not square: one above the
  // chosen recording loads a moment after the jump and pushes it down the
  // screen. Chrome's scroll anchoring puts it back; Safari has none. So for a
  // moment after a jump the recording is held at the top whenever the list
  // changes size — until the visitor scrolls, presses a key or touches the
  // page, which is theirs to move.
  /** @type {AbortController|undefined} */
  let holding

  /** @param {HTMLElement} item */
  const hold = (item) => {
    holding?.abort()
    const stop = new AbortController()
    holding = stop
    const end = () => stop.abort()
    setTimeout(end, 2500)
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
      window.addEventListener(type, end, { passive: true, signal: stop.signal })
    }
    // Any scroll this did not make is the visitor's, and ends the hold: a
    // drag on the scrollbar sends none of the events above.
    let held = window.scrollY
    window.addEventListener("scroll", () => {
      if (Math.abs(window.scrollY - held) > 2) end()
    }, { passive: true, signal: stop.signal })
    const settle = new ResizeObserver(() => {
      if (stop.signal.aborted) return
      item.scrollIntoView({ block: "start" })
      held = window.scrollY
    })
    const list = item.parentElement
    if (list) settle.observe(list)
    stop.signal.addEventListener("abort", () => settle.disconnect())
  }

  // A chosen cover crossfades the page to its recording rather than scrolling
  // through every recording between: the page jumps, and a view transition
  // fades the old view out and the new one in. Where the browser has no view
  // transitions, the recording fades in on its own. Reduced motion jumps.
  list.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = /** @type {HTMLAnchorElement|null} */ (/** @type {HTMLElement} */ (event.target).closest("a[data-slug]"))
    const item = link && document.getElementById(link.dataset.slug ?? "")
    if (!link || !item) return
    event.preventDefault()

    const jump = () => {
      mark(link)
      // Through the address, so Back returns and `:target` holds, as the
      // link alone would have done. The same address twice moves nothing.
      if (location.hash === `#${item.id}`) item.scrollIntoView({ block: "start" })
      else location.hash = item.id
      hold(item)
      // The focus goes with the page: to the recording's title, so the next
      // Tab is inside the recording and a screen reader says where it is. Left
      // on the cover, the next Tab went on through the index. `tabindex="-1"`
      // makes the title focusable without putting it in the Tab order.
      const heading = /** @type {HTMLElement|null} */ (item.querySelector("h2"))
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
    }

    if (reduceMotion.matches) return jump()

    const root = document.documentElement
    if (typeof document.startViewTransition === "function") {
      root.classList.add("recording-jump")
      const transition = document.startViewTransition(jump)
      transition.finished.finally(() => root.classList.remove("recording-jump"))
      return
    }

    jump()
    item.querySelector(".recording-card")?.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 450, easing: "ease-out" },
    )
  })
}
