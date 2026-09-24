// The Pause button a rotator carries: the hero's quotes and the home page's
// news. WCAG 2.2.2 asks for one on anything that moves on its own for more than
// five seconds. It is made here rather than written in the markup, because it
// does nothing without a script, and a rotator with one item or under reduced
// motion has nothing to pause.

/**
 * @param {Element} where the element the button is appended to
 * @param {string} what what it pauses, for its label: "quotes", "news"
 * @param {(paused: boolean) => void} onChange
 */
export function pauseButton(where, what, onChange) {
  const button = document.createElement("button")
  button.type = "button"
  button.className = "rotator-toggle"
  let paused = false
  const paint = () => { button.textContent = paused ? `Play ${what}` : `Pause ${what}` }
  paint()
  button.addEventListener("click", () => {
    paused = !paused
    paint()
    onChange(paused)
  })
  where.append(button)
  return button
}
