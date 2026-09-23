// Click-to-load YouTube embeds. The build emits a static thumbnail +
// play button (.video-facade); on click we swap in the real iframe
// pointed at youtube-nocookie.com. Net: zero YouTube requests until
// a visitor actually presses play, and no cookies set unless they do.

// YouTube serves maxresdefault.jpg as 1280x720 when available, but
// returns a 120x90 placeholder (not a 404) for older / low-res
// uploads. After load, check naturalWidth and downgrade to
// hqdefault.jpg (480x360, always present) when we hit the placeholder.
function backstopThumbnail(img) {
  if (img.naturalWidth > 120) return
  const id = img.closest(".video-facade")?.dataset.videoId
  if (!id) return
  img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}
for (const img of document.querySelectorAll(".video-facade > img")) {
  if (img.complete) backstopThumbnail(img)
  else img.addEventListener("load", () => backstopThumbnail(img), { once: true })
}

function loadFacade(facade) {
  const id = facade.dataset.videoId
  if (!id) return
  const iframe = document.createElement("iframe")
  iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&controls=0`
  iframe.title = "Video highlight"
  iframe.allow = "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
  iframe.allowFullscreen = true
  iframe.loading = "lazy"
  facade.replaceWith(iframe)
}

document.addEventListener("click", (e) => {
  const facade = e.target.closest(".video-facade")
  if (facade) loadFacade(facade)
})
