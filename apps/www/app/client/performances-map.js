// Performances page — fullscreen Google Maps with year filtering.
//
// Inputs (provided by the build step via the #map-bootstrap data island):
//   performances — array of { slug, title, date, venue, lat, lng }
//   mapsKey      — public Google Maps JS key
//   mapsMapId    — optional Cloud-styled Map ID
//
// DOM:
//   #performances-map  — root container
//   #map-canvas        — div the map renders into
//   #performance-list  — <ol> of rendered performance items (each has
//                        data-slug, data-year, data-lat, data-lng)
//   #year-selector     — <nav> of year chips driving the filter
//
// Pin grouping: performances sharing identical (lat,lng) collapse to a
// single marker. The InfoWindow content reuses the matching list item's
// fully styled markup (h-event microformat with calendar date box,
// title, location, summary) instead of a custom HTML chunk.

const $map        = document.getElementById("map-canvas")
const $list       = document.getElementById("performance-list")
const $year       = document.getElementById("year-selector")
const $container  = document.getElementById("performances-map")

const DEFAULT_CENTER = { lat: 42.2780, lng: -83.7382 }
const MAP_TYPE_ID    = "custom_style"
// Reduce visual noise: keep water + landmasses + admin borders, drop
// businesses, transit, and the road-name labels that crowd the
// performance markers. Roads + countries/states still render so the
// markers' geography reads at a glance.
const MAP_STYLE = [
  { featureType: "water",                stylers: [{ color: "#81d4fa" }] },
  { featureType: "poi",                  stylers: [{ visibility: "off" }] },
  { featureType: "poi.park",             elementType: "geometry", stylers: [{ visibility: "on" }] },
  { featureType: "transit",              stylers: [{ visibility: "off" }] },
  { featureType: "road",                 elementType: "labels",    stylers: [{ visibility: "off" }] },
  { featureType: "road.highway",         elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.neighborhood", stylers: [{ visibility: "off" }] },
]
const MARKER_IMAGE_URL = "/images/marker.png"
const MARKER_WIDTH     = 25
const MARKER_HEIGHT    = 45

// Build an <img> element to use as the AdvancedMarkerElement content.
// One element per marker — Maps takes ownership and reparents it.
function buildMarkerIcon(label) {
  const img = document.createElement("img")
  img.src = MARKER_IMAGE_URL
  img.width = MARKER_WIDTH
  img.height = MARKER_HEIGHT
  img.alt = label ?? ""
  return img
}

const INFO_WINDOW_DEFAULT_WIDTH = 320
const INFO_WINDOW_LONG_SUMMARY  = 250    // chars before we widen for readability

let googleMap = null
let infoWindow = null
let activeMarker = null
let markersByVenueKey = new Map()  // venueKey -> google.maps.marker.AdvancedMarkerElement

// Read the build-emitted bootstrap once at startup. CSP forbids inline
// scripts, so the build writes a JSON data island in <head>; this script
// parses it. Missing/malformed → empty bootstrap so the page degrades
// gracefully (sidebar still renders from the server-rendered HTML).
const bootstrap = (() => {
  const el = document.getElementById("map-bootstrap")
  if (!el) return {}
  // An attribute rather than script text: the page's template escapes attribute
  // values, so nothing in the data can close the tag it sits in.
  try { return JSON.parse(el.dataset.payload ?? el.textContent) ?? {} }
  catch { return {} }
})()

const venueKey = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`
const allPerformances = () => bootstrap.performances ?? []

// URL param wins; otherwise default to today's year so the map and sidebar
// populate immediately on first visit.
function currentYear() {
  return new URLSearchParams(location.search).get("year") || String(new Date().getFullYear())
}

function yearWasExplicit() {
  return new URLSearchParams(location.search).has("year")
}

function performancesForYear(year) {
  return allPerformances().filter((p) =>
    p.date && p.date.startsWith(String(year)) && p.lat != null && p.lng != null,
  )
}

function groupByVenue(performances) {
  const out = new Map()
  for (const p of performances) {
    const key = venueKey(p)
    if (!out.has(key)) out.set(key, [])
    out.get(key).push(p)
  }
  return out
}

// Locate the <article> in the list whose lat/lng matches a marker.
// Returns the most recently dated visible item so a marker click
// surfaces the performance the user is most likely looking at. List
// is in ascending date order, so the last match is the most recent.
function articleForVenue(lat, lng) {
  if (!$list) return null
  const key = `${lat.toFixed(6)},${lng.toFixed(6)}`
  const items = Array.from($list.querySelectorAll("article[data-lat]"))
    .filter((el) => !el.hidden && `${parseFloat(el.dataset.lat).toFixed(6)},${parseFloat(el.dataset.lng).toFixed(6)}` === key)
  return items[items.length - 1] ?? null
}

function openInfoForArticle(article, marker) {
  if (!article || !marker) return
  for (const el of $list.querySelectorAll("article.active")) el.classList.remove("active")
  article.classList.add("active")

  // Capture the originally-focused element so we can return focus to it
  // if Google's auto-focus pulls it into the bubble.
  const originalFocus = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null

  // Bring the matching sidebar row into view. Scrolling $list (not the
  // article itself) keeps the page scroll position unchanged. Subtract
  // the scroll-padding so the row's eyebrow isn't shaved at the top.
  if ($list) {
    const li = article.closest("li") ?? article
    const padTop = parseFloat(getComputedStyle($list).scrollPaddingBlockStart) || 0
    $list.scrollTo({ top: li.offsetTop - $list.offsetTop - padTop, behavior: "instant" })
  }

  // Clone, then reveal fields the list view keeps hidden (description,
  // event/ticket links). Pass the DOM node directly to setContent — no
  // outerHTML round-trip, which keeps the parse surface small.
  const clone = article.cloneNode(true)
  for (const el of clone.querySelectorAll(".p-summary.hidden, .u-url.hidden")) {
    el.classList.remove("hidden")
  }

  const summary  = clone.querySelector(".p-summary")
  const longBody = summary && summary.textContent.trim().length > INFO_WINDOW_LONG_SUMMARY
  // Cap to the viewport minus a small gutter; on mobile this becomes
  // the binding constraint and prevents the bubble from clipping past
  // the visible area. Long bodies widen up to 640px on desktop.
  const vpCap   = Math.max(240, window.innerWidth - 32)
  const maxWidth = longBody
    ? Math.min(640, vpCap)
    : Math.min(INFO_WINDOW_DEFAULT_WIDTH, vpCap)

  // The bubble is a dialog, and a dialog needs a name: the concert's title.
  const name = article.querySelector(".p-name")?.textContent.trim() ?? ""
  infoWindow.setContent(clone)
  infoWindow.setOptions({ maxWidth, ariaLabel: name })
  // Event selection always zooms in tight — the year-fit view stays
  // panoramic; opening a specific event commits to that location.
  googleMap.setZoom(5)
  infoWindow.open({ map: googleMap, anchor: marker })

  // Google Maps auto-focuses the first link inside the bubble on open,
  // which steals focus from whatever the user was on. Only intervene
  // when focus actually moved into the bubble — otherwise leave the
  // user's focus where it was. Also pan the map so the bubble lands
  // centered in the viewport (Google's default just nudges it into
  // view — we want it dead-center).
  google.maps.event.addListenerOnce(infoWindow, "domready", () => {
    const active = document.activeElement
    const bubble = $map?.querySelector(".gm-style-iw-c") ?? $map?.querySelector(".gm-style-iw")
    if (active instanceof HTMLElement && bubble && bubble.contains(active)) {
      active.blur()
      if (originalFocus) originalFocus.focus({ preventScroll: true })
    }
    if (bubble) {
      googleMap.panTo(marker.position)
      // Bubble + tail render above the marker, so shift the view so
      // the marker sits below center by half the bubble height + the
      // tail offset — that puts the bubble's middle at viewport center.
      const TAIL_OFFSET = 24
      googleMap.panBy(0, -(bubble.offsetHeight / 2 + TAIL_OFFSET))
    }
  })
  activeMarker = marker
}

function applyYearFilter(year) {
  if (!$list) return
  for (const item of $list.querySelectorAll("[data-year]")) {
    const match = !!year && item.dataset.year === String(year)
    item.hidden = !match
    const li = item.closest("li")
    if (li) li.hidden = !match
  }
}

function setMapVisible(visible) {
  if (!$map) return
  $map.hidden = !visible
}

// Auto-select the next-closest event in the current year only.
function findCurrentOrNextArticle() {
  if (!$list) return null
  if (currentYear() !== String(new Date().getFullYear())) return null
  const today = new Date().toISOString().slice(0, 10)
  const items = Array.from($list.querySelectorAll("article[data-slug]:not([hidden])"))
  let best = null
  let bestDate = ""
  for (const el of items) {
    const dt = (el.querySelector("time[datetime]")?.getAttribute("datetime") ?? "").slice(0, 10)
    if (dt < today) continue
    if (!best || dt < bestDate) { best = el; bestDate = dt }
  }
  return best
}

function scrollPerformancesIntoView() {
  if (!$container) return
  $container.scrollIntoView({ behavior: "smooth", block: "start" })
}

function clearMarkers() {
  for (const m of markersByVenueKey.values()) m.map = null
  markersByVenueKey.clear()
}

function renderMarkers(year) {
  if (!googleMap) return
  clearMarkers()
  if (!year) return

  const bySite = groupByVenue(performancesForYear(year))

  for (const [key, group] of bySite) {
    const { lat, lng } = group[0]
    const marker = new google.maps.marker.AdvancedMarkerElement({
      position: { lat, lng },
      map: googleMap,
      title: group[0].venue,
      content: buildMarkerIcon(group[0].venue),
    })
    marker.addListener("gmp-click", () => {
      const article = articleForVenue(lat, lng)
      openInfoForArticle(article, marker)
      scrollPerformancesIntoView()
    })
    markersByVenueKey.set(key, marker)
  }

  // Frame all markers for this year. fitBounds picks whatever zoom
  // shows them all; we don't clamp it. Event-click handlers zoom in
  // tighter via openInfoForArticle.
  const bounds = new google.maps.LatLngBounds()
  for (const marker of markersByVenueKey.values()) {
    const pos = marker.position
    if (pos) bounds.extend(pos)
  }
  if (!bounds.isEmpty()) googleMap.fitBounds(bounds)
}

// Sync the sidebar to the current year. Returns the year so callers
// can pass it to renderMarkers.
function syncSidebarToYear({ scroll = false } = {}) {
  const year = currentYear()
  if ($year) {
    let activeChip = null
    for (const chip of $year.querySelectorAll("a[data-year]")) {
      const is = chip.dataset.year === String(year)
      chip.classList.toggle("is-current", is)
      if (is) activeChip = chip
    }
    keepChipVisible(activeChip)
  }
  applyYearFilter(year)
  setMapVisible(true)
  if (scroll) scrollPerformancesIntoView()
  return year
}

// Keep the active chip centered in the strip so neighbouring years
// are visible on both sides. No-op when the strip doesn't overflow.
function keepChipVisible(chip) {
  if (!chip) return
  const strip = chip.closest("ol")
  if (!strip || strip.scrollWidth <= strip.clientWidth) return
  const target = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2
  strip.scrollTo({ left: Math.max(0, target), behavior: "smooth" })
}

function selectCurrentOrNext() {
  const article = findCurrentOrNextArticle()
  if (!article) return
  const lat = parseFloat(article.dataset.lat)
  const lng = parseFloat(article.dataset.lng)
  if (Number.isNaN(lat) || Number.isNaN(lng)) return
  const marker = markersByVenueKey.get(`${lat.toFixed(6)},${lng.toFixed(6)}`)
  if (!marker) return
  openInfoForArticle(article, marker)
  // openInfoForArticle now handles scrolling the sidebar.
}

async function initMap() {
  if (!$map) return
  // Load both the base maps library and the marker library (the
  // latter provides AdvancedMarkerElement, which replaces the
  // deprecated google.maps.Marker).
  await Promise.all([
    google.maps.importLibrary("maps"),
    google.maps.importLibrary("marker"),
  ])

  // If a Cloud-based Map ID is provided, use it (vector rendering +
  // Cloud-managed style). Otherwise fall back to the legacy raster
  // map + in-JS StyledMapType so the page still works without env
  // config locally.
  const mapId = typeof bootstrap.mapsMapId === "string" && bootstrap.mapsMapId
    ? bootstrap.mapsMapId
    : null

  const baseOpts = {
    disableDefaultUI: true,
    draggable: true,
    // Zoom is fixed for the lifetime of the page — no scroll-wheel
    // zoom, no pinch, no double-click, no +/- keys, and no
    // programmatic re-zoom on year switch. Set once at init and held.
    scrollwheel: false,
    disableDoubleClickZoom: true,
    keyboardShortcuts: false,
    gestureHandling: "none",
    zoom: 5,
    center: DEFAULT_CENTER,
  }

  googleMap = new google.maps.Map($map, mapId
    ? { ...baseOpts, mapId }
    : {
        ...baseOpts,
        mapTypeId: MAP_TYPE_ID,
        mapTypeControlOptions: {
          mapTypeIds: [google.maps.MapTypeId.ROADMAP, MAP_TYPE_ID],
        },
      })
  if (!mapId) {
    googleMap.mapTypes.set(MAP_TYPE_ID, new google.maps.StyledMapType(MAP_STYLE, { name: "" }))
  }

  infoWindow = new google.maps.InfoWindow()

  const year = syncSidebarToYear({ scroll: yearWasExplicit() })
  renderMarkers(year)
  if (year) selectCurrentOrNext()

  // Tell Maps to re-measure when the canvas resizes (initial layout
  // settling, mobile orientation flip, viewport resize). Zoom and
  // center stay put — only the tile grid relayouts.
  if (typeof ResizeObserver !== "undefined") {
    const resizeObserver = new ResizeObserver(() => {
      if (!googleMap) return
      google.maps.event.trigger(googleMap, "resize")
    })
    resizeObserver.observe($map)
  }
}

// Year chips — push history instead of reloading, then re-render.
if ($year) {
  $year.addEventListener("click", (event) => {
    const chip = event.target.closest("a[data-year]")
    if (!chip) return
    event.preventDefault()
    history.pushState({}, "", chip.getAttribute("href"))
    const year = syncSidebarToYear({ scroll: false })
    if (googleMap) renderMarkers(year)
    if (!$list) return
    // Current year with a current-or-next event: select it (which
    // highlights the row, scrolls silently, and opens its marker).
    // Any other year: jump the list to the top.
    if (findCurrentOrNextArticle()) {
      selectCurrentOrNext()
    } else {
      $list.scrollTo({ top: 0, behavior: "instant" })
    }
  })
}

// Back/forward keep the year in sync.
window.addEventListener("popstate", () => {
  const year = syncSidebarToYear({ scroll: false })
  if (googleMap) renderMarkers(year)
})

// Click an article in the list → open its marker's InfoWindow.
if ($list) {
  $list.addEventListener("click", (event) => {
    const article = event.target.closest("article[data-slug]")
    if (!article) return
    event.preventDefault()
    const lat = parseFloat(article.dataset.lat)
    const lng = parseFloat(article.dataset.lng)
    if (Number.isNaN(lat) || Number.isNaN(lng)) return
    const marker = markersByVenueKey.get(`${lat.toFixed(6)},${lng.toFixed(6)}`)
    if (marker) {
      openInfoForArticle(article, marker)
      scrollPerformancesIntoView()
    }
  })
}

// ---------- Google Maps loader ----------
//
// Adapted from Google's recommended inline bootstrap, fixed:
//   - no async Promise executor (rejections were silently swallowed)
//   - error path actually rejects instead of assigning `undefined` to
//     the cached promise, so subsequent `importLibrary` calls reject
//     reliably.

function loadGoogleMaps(opts) {
  const ns      = (window.google ||= {})
  const maps    = (ns.maps ||= {})
  const SCRIPT  = "The Google Maps JavaScript API"
  const CALLBK  = "__ib__"
  const queued  = new Set()
  let scriptPromise = null

  function loadScript() {
    if (scriptPromise) return scriptPromise
    scriptPromise = new Promise((resolve, reject) => {
      const params = new URLSearchParams()
      params.set("libraries", [...queued].join(","))
      for (const [k, v] of Object.entries(opts)) {
        params.set(k.replace(/[A-Z]/g, (t) => "_" + t[0].toLowerCase()), v)
      }
      params.set("callback", "google.maps." + CALLBK)
      const s = document.createElement("script")
      s.src   = `https://maps.googleapis.com/maps/api/js?${params}`
      s.async = true
      s.nonce = document.querySelector("script[nonce]")?.nonce || ""
      s.onerror = () => reject(new Error(SCRIPT + " could not load."))
      maps[CALLBK] = resolve
      document.head.append(s)
    })
    return scriptPromise
  }

  if (maps.importLibrary) {
    console.warn(SCRIPT + " only loads once. Ignoring:", opts)
    return
  }
  maps.importLibrary = (lib, ...rest) => {
    queued.add(lib)
    return loadScript().then(() => maps.importLibrary(lib, ...rest))
  }
}

loadGoogleMaps({ key: bootstrap.mapsKey, v: "weekly" })

document.addEventListener("DOMContentLoaded", () => {
  // Filter the sidebar immediately, before Maps loads, so users see
  // the current year's events even on a viewer without a Maps key.
  syncSidebarToYear({ scroll: yearWasExplicit() })

  // Maps after the hero, not beside it. Loading ~150 KB of Maps script with
  // the page took the bandwidth the hero photo needed: the largest paint on
  // the home page came at 5.6s on a phone.
  //
  // On /performances the map is the page, just under the hero, so it starts
  // once the page has loaded. On the home page it is thousands of pixels down,
  // so it starts a screen before it is scrolled to, and a visitor who never
  // gets that far never fetches it. A year link (`?year=`) scrolls straight to
  // the map, which the observer sees like any other scroll.
  if (!$map || typeof IntersectionObserver === "undefined") return initMap()
  let started = false
  const start = () => {
    if (started) return
    started = true
    observer.disconnect()
    initMap()
  }
  const primary = $map.getBoundingClientRect().top + scrollY < innerHeight * 2
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) start()
  }, { rootMargin: primary ? "0px" : "100% 0px" })
  observer.observe($map)
  if (primary) addEventListener("load", () => setTimeout(start), { once: true })
})
