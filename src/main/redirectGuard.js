// Guards against two common abuse patterns:
//   1. "redirect chains" — a page bouncing the user through several
//      server-side redirects in quick succession (classic malvertising /
//      scareware pattern).
//   2. Unsolicited popups — pages calling window.open() without the user
//      having actually clicked anything.
//
// Both are wired per-webContents by the tab manager when a tab is created.

const REDIRECT_WINDOW_MS = 4000;
const REDIRECT_LIMIT = 4; // more than this many redirects inside the window trips the guard

function attachRedirectGuard(webContents, onSuspiciousRedirect) {
  let redirectTimestamps = [];

  webContents.on("will-redirect", (event) => {
    const now = Date.now();
    redirectTimestamps = redirectTimestamps.filter((t) => now - t < REDIRECT_WINDOW_MS);
    redirectTimestamps.push(now);

    if (redirectTimestamps.length > REDIRECT_LIMIT) {
      event.preventDefault();
      redirectTimestamps = [];
      onSuspiciousRedirect(webContents);
    }
  });

  webContents.on("did-navigate", () => {
    redirectTimestamps = [];
  });
}

/**
 * Governs window.open()/target=_blank behaviour for a webContents.
 * Every "new window" request is routed to onNewWindowRequest instead of
 * actually opening a native window — VEIL turns these into Glance previews
 * or new tabs, never silent popups.
 */
function attachPopupGuard(webContents, onNewWindowRequest) {
  webContents.setWindowOpenHandler(({ url, disposition }) => {
    onNewWindowRequest(url, disposition);
    return { action: "deny" }; // we always handle it ourselves
  });
}

module.exports = { attachRedirectGuard, attachPopupGuard };
