(function () {
  "use strict";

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
