function isMod(input) {
  return process.platform === "darwin" ? input.meta : input.control;
}

function registerShortcuts(webContents, actions) {
  webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const mod = isMod(input);
    const key = input.key.toLowerCase();

    // ── Tab / workspace management ─────────────────────────────────────────
    if (mod && key === "t") { event.preventDefault(); actions.newTab(); return; }
    if (mod && key === "w") { event.preventDefault(); actions.closeFocusedTab(); return; }
    if (mod && key === "l") { event.preventDefault(); actions.focusOmnibox(); return; }
    if (mod && key === "\\") { event.preventDefault(); actions.toggleSplit(); return; }
    if (mod && !input.shift && /^[1-9]$/.test(key)) {
      event.preventDefault();
      actions.switchWorkspaceByIndex(parseInt(key, 10) - 1);
      return;
    }
    if (mod && input.shift && key === "f") { event.preventDefault(); actions.toggleChrome(); return; }

    // ── Navigation ────────────────────────────────────────────────────────
    if (input.alt && input.key === "ArrowLeft")  { event.preventDefault(); actions.goBack();    return; }
    if (input.alt && input.key === "ArrowRight") { event.preventDefault(); actions.goForward(); return; }
    if ((mod && key === "r") || input.key === "F5") { event.preventDefault(); actions.reload(); return; }

    // ── Find in page ──────────────────────────────────────────────────────
    if (mod && !input.shift && key === "f") { event.preventDefault(); actions.openFind(); return; }

    // ── Zoom ──────────────────────────────────────────────────────────────
    if (mod && (key === "=" || key === "+")) { event.preventDefault(); actions.zoomIn();    return; }
    if (mod && key === "-")                  { event.preventDefault(); actions.zoomOut();   return; }
    if (mod && key === "0")                  { event.preventDefault(); actions.zoomReset(); return; }

    // ── Escape / close ────────────────────────────────────────────────────
    if (key === "escape") { actions.escape(); return; }
  });
}

module.exports = { registerShortcuts };
