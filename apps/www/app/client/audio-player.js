// Singleton audio player. Any element with [data-url] toggles playback.
// The play/stop icons inside the trigger swap via the `hidden` class;
// aria-pressed reflects state for assistive tech.
//
// A live-excerpt row also shows its length, and while its sample plays the
// length counts down to show how much is left. Every page with excerpts loads
// this file — the home page, Project Encore and the concerto pages — so the
// length is read here rather than in one page's script.

const audio = new Audio()
audio.preload = "none"

const PLAY_ICON = "[data-id='audio-player-play-icon']"
const STOP_ICON = "[data-id='audio-player-stop-icon']"

let currentButton = null

// ---------- Durations ----------

// A length is shown as "3:25", which a screen reader can read as a time of
// day. Each slot is a `<time>` carrying the ISO duration, with the clock form
// for the eye and the words for the ear.
const spoken = typeof Intl.DurationFormat === "function"
  ? (m, s) => new Intl.DurationFormat("en", { style: "long" }).format({ minutes: m, seconds: s })
  : (m, s) => [m && `${m} minute${m === 1 ? "" : "s"}`, `${s} second${s === 1 ? "" : "s"}`].filter(Boolean).join(", ")

/** Writes `seconds` into a length slot. @param {HTMLTimeElement} slot @param {number} seconds */
function writeLength(slot, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return
  const total = Math.round(seconds)
  const m = Math.floor(total / 60)
  const s = total % 60
  slot.dateTime = `PT${m ? `${m}M` : ""}${s}S`
  const clock = document.createElement("span")
  clock.setAttribute("aria-hidden", "true")
  clock.textContent = `${m}:${String(s).padStart(2, "0")}`
  const words = document.createElement("span")
  words.className = "visually-hidden"
  words.textContent = spoken(m, s)
  slot.replaceChildren(clock, words)
}

/** The row's length slot, for a trigger inside a live-excerpt row. */
function slotFor(button) {
  return button?.closest("li[data-url]")?.querySelector("[data-duration]") ?? null
}

/** Put a row's slot back to the full length, once a sample stops being the one playing. */
function showTotal(button) {
  const slot = slotFor(button)
  if (slot?.dataset.total) writeLength(slot, Number(slot.dataset.total))
}

// Fills each row's `.duration` span by reading audio metadata. Uses
// preload="metadata" so only the file header is fetched (not the full
// MP3). Defers via IntersectionObserver so rows below the fold don't
// trigger requests until they're near the viewport.
function probeDuration(row) {
  const slot = row.querySelector("[data-duration]")
  if (!slot || slot.dataset.total) return
  const url = row.dataset.url
  if (!url) return
  const probe = new Audio()
  probe.preload = "metadata"
  probe.src = url
  probe.addEventListener(
    "loadedmetadata",
    () => {
      if (!Number.isFinite(probe.duration)) return
      slot.dataset.total = String(probe.duration)
      // Not while this row is the one counting down.
      if (!row.classList.contains("is-playing")) writeLength(slot, probe.duration)
    },
    { once: true },
  )
  probe.addEventListener(
    "error",
    () => {
      /* leave the slot empty so :empty hides it */
    },
    { once: true },
  )
}

function bootDurationProbes() {
  const rows = document.querySelectorAll(".live-item[data-url]")
  if (rows.length === 0) return
  if (typeof IntersectionObserver !== "function") {
    rows.forEach(probeDuration)
    return
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          probeDuration(entry.target)
          io.unobserve(entry.target)
        }
      }
    },
    { rootMargin: "200px 0px" },
  )
  rows.forEach((row) => io.observe(row))
}

if (document.readyState === "complete") bootDurationProbes()
else window.addEventListener("load", bootDurationProbes, { once: true })

// The time left, counting down, in the row that is playing. A paused sample
// keeps its time left — playing it again resumes from there — and one that ends
// or gives way to another goes back to its full length.
audio.addEventListener("timeupdate", () => {
  const slot = slotFor(currentButton)
  if (!slot || !Number.isFinite(audio.duration)) return
  slot.dataset.total ||= String(audio.duration)
  writeLength(slot, audio.duration - audio.currentTime)
})

// ---------- Playback ----------

function setPlayingState(button, playing) {
  if (!button) return
  const playEl = button.querySelector(PLAY_ICON)
  const stopEl = button.querySelector(STOP_ICON)
  if (playEl) playEl.classList.toggle("hidden", playing)
  if (stopEl) stopEl.classList.toggle("hidden", !playing)
  // The name stays the one the page gave it, "Play sample of …": a toggle
  // button says its state through aria-pressed, and a name changed to "Pause
  // sample" said it twice and left every button on the page with one name.
  button.setAttribute("aria-pressed", playing ? "true" : "false")
  // Mark the containing row (e.g. .live-item) so it can paint a
  // now-playing rail / tint. The row is whichever ancestor li also
  // carries data-url; for a bare audio-button this is a no-op.
  const row = button.closest("li[data-url]")
  if (row) row.classList.toggle("is-playing", playing)
}

function resetButton(button) {
  setPlayingState(button, false)
  showTotal(button)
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
  // A click anywhere on a live-excerpt row plays it, and the row carries the
  // URL too; the button in it is what holds the state. Taking the row itself
  // put `aria-pressed` on the `<li>` and left the button saying "not pressed"
  // while its stop icon showed.
  let target = event.target.closest("[data-url]")
  if (target?.matches("li")) target = target.querySelector("button[data-url]") ?? target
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
