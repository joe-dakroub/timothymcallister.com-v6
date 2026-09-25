// Click-to-load YouTube embeds. The build emits a static thumbnail +
// play button (.video-facade); on click we swap in the real iframe
// pointed at youtube-nocookie.com. Net: zero YouTube requests until
// a visitor actually presses play, and no cookies set unless they do.
// The still is YouTube's image served from this site (`lib/stills.js`).

// The build lists only the stills YouTube had then (`withStills`). A
// still that has since gone comes back as YouTube's 120x90 placeholder;
// fall back to hqdefault.jpg (480x360, always present), dropping the
// srcset, which would otherwise win over the new src.
function backstopThumbnail(img) {
  if (img.naturalWidth > 120) return
  const id = img.closest(".video-facade")?.dataset.videoId
  if (!id) return
  img.removeAttribute("srcset")
  img.src = `/video-stills/${id}/hqdefault.jpg`
}
for (const img of document.querySelectorAll(".video-facade > img")) {
  if (img.complete) backstopThumbnail(img)
  else img.addEventListener("load", () => backstopThumbnail(img), { once: true })
}

function loadFacade(facade) {
  const id = facade.dataset.videoId
  if (!id) return
  const iframe = document.createElement("iframe")
  // With YouTube's controls: pause, seek, volume and captions are the
  // visitor's, and `controls=0` took all four away.
  iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`
  iframe.title = facade.dataset.title || "Video highlight"
  // Fullscreen once, in `allow`: with `allowFullscreen` too, Chrome warns that
  // the two overlap.
  iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"
  facade.replaceWith(iframe)
  // The button that had focus is gone; the player takes it, so a keyboard
  // user is where the video is rather than back at the top of the page.
  iframe.focus()
}

document.addEventListener("click", (e) => {
  const facade = e.target.closest(".video-facade")
  if (facade) loadFacade(facade)
})
