(function () {
  "use strict";

  // ── 1. Cosmetic Ad & Tracker Blocker ───────────────────────────────────────
  function injectCosmeticAdblock() {
    if (document.getElementById("__veil_adblock_css__")) return;
    const style = document.createElement("style");
    style.id = "__veil_adblock_css__";
    style.textContent = `
      /* Universal ad element hiding */
      ins.adsbygoogle,
      [id*="google_ads"],
      [id*="gpt-ad"],
      [class*="ad-container"],
      [class*="ad-banner"],
      [class*="ad-wrapper"],
      .ad-slot,
      .ad-zone,
      .advertisement,
      /* YouTube specific ad elements */
      ytd-ad-slot-renderer,
      ytd-banner-promo-renderer,
      ytd-in-feed-ad-layout-renderer,
      ytd-player-legacy-desktop-watch-ads-renderer,
      .ytp-ad-module,
      .ytp-ad-overlay-container,
      .ytp-ad-message-container,
      #player-ads,
      #panels.ytd-watch-flexy > ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"] {
        display: none !important;
        visibility: hidden !important;
        height: 0 !important;
        max-height: 0 !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectCosmeticAdblock);
  } else {
    injectCosmeticAdblock();
  }

  // ── 2. YouTube Video Ad Auto-Skipper & Fast-Forward ────────────────────────
  if (location.hostname.includes("youtube.com")) {
    setInterval(() => {
      const player = document.querySelector("#movie_player");
      if (!player) return;

      const isAdShowing = player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting");
      if (isAdShowing) {
        const video = player.querySelector("video");
        if (video) {
          video.muted = true;
          if (isFinite(video.duration) && video.duration > 0) {
            video.currentTime = video.duration;
          }
          video.playbackRate = 16.0;
        }

        // Click skip buttons
        const skipBtn = player.querySelector(
          ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-overlay-close-button"
        );
        if (skipBtn) {
          skipBtn.click();
        }
      }
    }, 250);
  }

  // ── 3. Glance & Link Handlers ──────────────────────────────────────────────
  const TRIGGER = window.__VEIL_GLANCE_TRIGGER__ || "alt";

  const MODIFIER_CHECK = {
    alt:   (e) => e.altKey  && !e.ctrlKey  && !e.shiftKey && !e.metaKey,
    ctrl:  (e) => e.ctrlKey && !e.altKey   && !e.shiftKey && !e.metaKey,
    shift: (e) => e.shiftKey && !e.altKey  && !e.ctrlKey  && !e.metaKey,
  };

  const isTrigger = MODIFIER_CHECK[TRIGGER] || MODIFIER_CHECK.alt;

  function nearestAnchor(e) {
    return e.composedPath().find(
      (el) => el instanceof HTMLAnchorElement && el.href
    );
  }

  function isSpecialHref(href) {
    return (
      href.startsWith("javascript:") ||
      href.startsWith("#") ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:")
    );
  }

  // Alt/Ctrl/Shift + Click → Glance
  document.addEventListener("click", (e) => {
    if (!isTrigger(e)) return;
    const link = nearestAnchor(e);
    if (!link || isSpecialHref(link.href)) return;

    e.preventDefault();
    e.stopPropagation();

    if (window.veil && window.veil.openGlance) {
      window.veil.openGlance(link.href);
    }
  }, { capture: true });

  // Ctrl/Cmd + Click → New tab (only if trigger isn't ctrl)
  document.addEventListener("click", (e) => {
    const isMeta = e.metaKey || e.ctrlKey;
    if (!isMeta || e.altKey || e.shiftKey) return;
    if (TRIGGER === "ctrl") return;

    const link = nearestAnchor(e);
    if (!link || isSpecialHref(link.href)) return;

    e.preventDefault();
    e.stopPropagation();

    if (window.veil && window.veil.newTabWithUrl) {
      window.veil.newTabWithUrl(link.href);
    }
  }, { capture: true });
})();
