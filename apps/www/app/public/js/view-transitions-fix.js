// View Transitions API surfaces AbortError / InvalidStateError on its
// internal promise when the user navigates again before the previous
// transition finishes. Harmless, but it litters the console. Sync,
// load-early so the listener is attached before any transition can
// reject.
window.addEventListener("unhandledrejection", function (event) {
  var reason = event.reason || {}
  var name   = reason.name || ""
  var msg    = reason.message || ""
  if ((name === "AbortError" || name === "InvalidStateError") && /Transition/i.test(msg)) {
    event.preventDefault()
  }
})
