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
// are still there, so every item can be reached by choice.

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

const PAUSE = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor"/></svg>'
const PLAY = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 1.5l7 4.5-7 4.5z" fill="currentColor"/></svg>'

/**
 * @param {object} options
 * @param {HTMLElement} options.root  the rotator; focus inside it holds the rotation
 * @param {number} options.count  how many items there are
 * @param {number} options.intervalMs  how long each is shown
 * @param {string} options.what  what it rotates, plural, for the labels: "quotes"
 * @param {string} options.one  one of them, for a step's label: "Quote"
 * @param {(index: number) => void} options.show  shows item `index`
 * @param {(controls: HTMLElement) => void} options.mount  puts the controls in the page
 */
export function rotator({ root, count, intervalMs, what, one, show, mount }) {
  let index = 0
  let paused = false
  const auto = !reduceMotion.matches

  const controls = document.createElement("div")
  controls.className = "rotator-controls"
  controls.setAttribute("role", "group")
  controls.setAttribute("aria-label", `${one} controls`)
  controls.style.setProperty("--rotator-ms", `${intervalMs}ms`)

  const toggle = document.createElement("button")
  toggle.type = "button"
  toggle.className = "rotator-toggle"
  const paint = () => {
    toggle.innerHTML = `${paused ? PLAY : PAUSE}<span class="visually-hidden">${paused ? "Play" : "Pause"} ${what}</span>`
  }
  paint()
  toggle.addEventListener("click", () => {
    paused = !paused
    paint()
    hold()
  })
  // `is-auto` is what gives the current step its fill animation.
  if (auto) {
    controls.classList.add("is-auto")
    controls.append(toggle)
  }

  const steps = document.createElement("ol")
  steps.className = "rotator-steps"
  const buttons = Array.from({ length: count }, (_, i) => {
    const li = document.createElement("li")
    const step = document.createElement("button")
    step.type = "button"
    step.className = "rotator-step"
    step.setAttribute("aria-label", `${one} ${i + 1} of ${count}`)
    step.innerHTML = '<span class="rotator-bar"><span class="rotator-fill"></span></span>'
    step.addEventListener("click", () => go(i))
    li.append(step)
    steps.append(li)
    return step
  })
  controls.append(steps)

  function go(next) {
    if (next === index) return
    buttons[index].removeAttribute("aria-current")
    index = next
    show(index)
    buttons[index].setAttribute("aria-current", "true")
  }
  buttons[0].setAttribute("aria-current", "true")

  // The next item comes when the current fill ends. Only the current step
  // has an animation, so the event can come from nowhere else.
  steps.addEventListener("animationend", () => go((index + 1) % count))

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
  // After the focus has moved, so `activeElement` is where it went.
  root.addEventListener("focusout", () => setTimeout(hold))
  document.addEventListener("visibilitychange", hold)

  mount(controls)
  return controls
}
