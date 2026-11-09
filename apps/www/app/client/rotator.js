// The controls a rotator carries: the hero's quotes and the home page's news.
// A Pause button, which WCAG 2.2.2 asks for on anything that moves on its own
// for more than five seconds, and a step per item — the current one fills as
// its time runs, and any one can be picked. They are made here rather than
// written in the markup, because they do nothing without a script.
//
// The fill is the clock. The next item comes when the current step's fill
// animation ends, so a pause is one `animation-play-state` and the bar and the
// timer cannot drift apart; resuming carries on from where the fill stopped.
// Under reduced motion nothing fills and nothing moves on its own: the steps
// are still there, so every item can be reached by choice. The preference is
// followed while the page is open, not only read when it loads.
//
// Built with `createElement`, never from a string: the site's report-only
// policy requires Trusted Types, and every page with a rotator was reporting
// the markup this used to write with `innerHTML`.

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

const SVG = "http://www.w3.org/2000/svg"
const PAUSE = "M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z"
const PLAY = "M3 1.5l7 4.5-7 4.5z"

/** A 10px glyph from one path. @param {string} d */
function glyph(d) {
  const svg = document.createElementNS(SVG, "svg")
  svg.setAttribute("viewBox", "0 0 12 12")
  svg.setAttribute("width", "10")
  svg.setAttribute("height", "10")
  svg.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(SVG, "path")
  path.setAttribute("d", d)
  path.setAttribute("fill", "currentColor")
  svg.append(path)
  return svg
}

/** @param {string} className @param {...(Node|string)} children */
function span(className, ...children) {
  const el = document.createElement("span")
  el.className = className
  el.append(...children)
  return el
}

/**
 * @param {object} options
 * @param {HTMLElement} options.root  the rotator; focus inside it holds the rotation
 * @param {number} options.count  how many items there are
 * @param {number} options.intervalMs  how long each is shown
 * @param {string} options.what  what it rotates, plural, for the labels: "quotes"
 * @param {string} options.one  one of them, for a step's label: "Quote"
 * @param {(index: number) => void} options.show  shows item `index`
 * @param {(index: number) => string} options.describe  item `index` in words, for a screen reader
 * @param {(controls: HTMLElement) => void} options.mount  puts the controls in the page
 */
export function rotator({ root, count, intervalMs, what, one, show, describe, mount }) {
  let index = 0
  let paused = false

  const controls = document.createElement("div")
  controls.className = "rotator-controls"
  controls.setAttribute("role", "group")
  controls.setAttribute("aria-label", `${one} controls`)
  controls.style.setProperty("--rotator-ms", `${intervalMs}ms`)

  const toggle = document.createElement("button")
  toggle.type = "button"
  toggle.className = "rotator-toggle"
  const paint = () => {
    toggle.replaceChildren(glyph(paused ? PLAY : PAUSE), span("visually-hidden", `${paused ? "Play" : "Pause"} ${what}`))
  }
  paint()
  toggle.addEventListener("click", () => {
    paused = !paused
    paint()
    hold()
  })

  // One Tab stop for the steps, and the arrow keys between them. Every step
  // in the Tab order made a hero eleven stops before the page's content.
  const steps = document.createElement("ol")
  steps.className = "rotator-steps"
  const buttons = Array.from({ length: count }, (_, i) => {
    const li = document.createElement("li")
    const step = document.createElement("button")
    step.type = "button"
    step.className = "rotator-step"
    step.tabIndex = i === 0 ? 0 : -1
    step.setAttribute("aria-label", `${one} ${i + 1} of ${count}`)
    step.append(span("rotator-bar", span("rotator-fill")))
    step.addEventListener("click", () => go(i, true))
    li.append(step)
    steps.append(li)
    return step
  })
  steps.addEventListener("keydown", (event) => {
    const keys = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: count - 1 }
    const to = keys[/** @type {keyof typeof keys} */ (event.key)]
    if (to === undefined) return
    event.preventDefault()
    go((to + count) % count, true)
    buttons[index].focus()
  })

  // Said when an item changes because someone asked for it, or while nothing
  // moves on its own. Not on every automatic turn, which would talk over
  // whatever the listener is reading.
  const status = span("visually-hidden")
  status.setAttribute("role", "status")

  controls.append(toggle, steps, status)

  /** @param {number} next @param {boolean} [chosen] */
  function go(next, chosen = false) {
    if (next === index) return
    buttons[index].removeAttribute("aria-current")
    buttons[index].tabIndex = -1
    index = next
    show(index)
    buttons[index].setAttribute("aria-current", "true")
    buttons[index].tabIndex = 0
    status.textContent = chosen || !moving() ? describe(index) : ""
  }
  buttons[0].setAttribute("aria-current", "true")

  // The next item comes when the current fill ends. Only the current step
  // has an animation, so the event can come from nowhere else.
  steps.addEventListener("animationend", () => go((index + 1) % count))

  // `is-auto` is what gives the current step its fill animation, and so what
  // makes the rotator move at all.
  const moving = () => controls.classList.contains("is-auto") && !controls.classList.contains("is-held")
  function motion() {
    controls.classList.toggle("is-auto", !reduceMotion.matches)
    toggle.hidden = reduceMotion.matches
  }
  motion()
  reduceMotion.addEventListener("change", motion)

  // Held while Pause says so, while the tab is hidden, and while keyboard
  // focus is inside, so a keyboard user is not reading an item as it goes.
  // Not a pointer's focus: a click on a step would otherwise stop the
  // rotation until the next click somewhere else. Not on hover either — the
  // hero fills the first screen, and a resting pointer would stop it for good.
  function hold() {
    const focus = document.activeElement
    const reading = focus instanceof HTMLElement && root.contains(focus) && focus.matches(":focus-visible")
    controls.classList.toggle("is-held", paused || document.hidden || reading)
  }
  root.addEventListener("focusin", hold)
  // A video started inside stops the rotation for good, as Pause does: the
  // next item would hide the player while it plays. A YouTube facade is a
  // click; a player of the site's own says `play`, which does not bubble.
  const stop = () => {
    if (paused) return
    paused = true
    paint()
    hold()
  }
  root.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest(".video-facade")) stop()
  })
  root.addEventListener("play", stop, true)
  // After the focus has moved, so `activeElement` is where it went.
  root.addEventListener("focusout", () => setTimeout(hold))
  document.addEventListener("visibilitychange", hold)

  mount(controls)
  return controls
}
