// Singleton audio player. Any element with [data-url] toggles playback.
// The play/stop icons inside the trigger swap via the `hidden` class;
// aria-pressed + aria-label reflect state for assistive tech.

const audio = new Audio()
audio.preload = "none"

const PLAY_ICON = "[data-id='audio-player-play-icon']"
const STOP_ICON = "[data-id='audio-player-stop-icon']"

let currentButton = null

function setPlayingState(button, playing) {
  if (!button) return
  const playEl = button.querySelector(PLAY_ICON)
  const stopEl = button.querySelector(STOP_ICON)
  if (playEl) playEl.classList.toggle("hidden", playing)
  if (stopEl) stopEl.classList.toggle("hidden", !playing)
  button.setAttribute("aria-pressed", playing ? "true" : "false")
  button.setAttribute("aria-label",   playing ? "Pause sample" : "Play sample")
  // Mark the containing row (e.g. .live-item) so it can paint a
  // now-playing rail / tint. The row is whichever ancestor li also
  // carries data-url; for a bare audio-button this is a no-op.
  const row = button.closest("li[data-url]")
  if (row) row.classList.toggle("is-playing", playing)
}

function resetButton(button) {
  setPlayingState(button, false)
}

// Compare resolved URLs so a relative `data-url` doesn't show as
// "different" from `audio.src` after the browser absolutises it.
function sameSource(target) {
  if (!target) return false
  const next = new URL(target.dataset.url, location.href).href
  return audio.src === next
}

audio.addEventListener("ended", () => resetButton(currentButton))
audio.addEventListener("error", () => {
  resetButton(currentButton)
  currentButton = null
})

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-url]")
  if (!target) return

  if (!sameSource(target)) {
    audio.src = target.dataset.url
    if (currentButton && currentButton !== target) resetButton(currentButton)
    currentButton = target
  }

  if (audio.paused) {
    const playing = audio.play()
    setPlayingState(currentButton, true)
    if (playing && typeof playing.catch === "function") {
      playing.catch(() => resetButton(currentButton))
    }
  } else {
    audio.pause()
    setPlayingState(currentButton, false)
  }
})
