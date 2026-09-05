function isMod(input) {
  return process.platform === "darwin" ? input.meta : input.control;
}

function registerShortcuts(webContents, actions) {
  webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const mod   = isMod(input);
    const alt   = !!input.alt;
    const shift = !!input.shift;
    const key   = (input.key || "").toLowerCase();

    // ── Tab Management ─────────────────────────────────────────────────────────
    // Ctrl+Shift+T: Reopen closed tab (Undo close)
    if (mod && shift && key === "t") {
      event.preventDefault();
      actions.reopenClosedTab();
      return;
    }

    // Ctrl+T: New Tab
    if (mod && !shift && !alt && key === "t") {
      event.preventDefault();
      actions.newTab();
      return;
    }

    // Ctrl+Shift+W: Close all tabs / close workspace
    if (mod && shift && !alt && key === "w") {
      event.preventDefault();
      actions.closeWorkspaceOrAll();
      return;
    }

    // Ctrl+W: Close focused tab
    if (mod && !shift && !alt && key === "w") {
      event.preventDefault();
      actions.closeFocusedTab();
      return;
    }

    // Ctrl+Tab / Ctrl+PageDown: Next tab
    if ((mod && !shift && key === "tab") || (mod && key === "pagedown")) {
      event.preventDefault();
      actions.nextTab();
      return;
    }

    // Ctrl+Shift+Tab / Ctrl+PageUp: Previous tab
    if ((mod && shift && key === "tab") || (mod && key === "pageup")) {
      event.preventDefault();
      actions.prevTab();
      return;
    }

    // Ctrl+1 through Ctrl+8: Switch to tab 1..8
    if (mod && !shift && !alt && /^[1-8]$/.test(key)) {
      event.preventDefault();
      actions.switchTabByIndex(parseInt(key, 10) - 1);
      return;
    }

    // Ctrl+9: Switch to last tab in active workspace
    if (mod && !shift && !alt && key === "9") {
      event.preventDefault();
      actions.switchTabToLast();
      return;
    }

    // ── Workspaces (Zen-style) ────────────────────────────────────────────────
    // Alt+1..9 or Ctrl+Alt+1..9: Switch to workspace 1..9
    if (((alt && !mod && !shift) || (alt && mod && !shift)) && /^[1-9]$/.test(key)) {
      event.preventDefault();
      actions.switchWorkspaceByIndex(parseInt(key, 10) - 1);
      return;
    }

    // Ctrl+Alt+Right: Next workspace
    if (mod && alt && input.key === "ArrowRight") {
      event.preventDefault();
      actions.nextWorkspace();
      return;
    }

    // Ctrl+Alt+Left: Previous workspace
    if (mod && alt && input.key === "ArrowLeft") {
      event.preventDefault();
      actions.prevWorkspace();
      return;
    }

    // Ctrl+Shift+S: Toggle sidebar collapse (Zen style)
    if (mod && shift && key === "s") {
      event.preventDefault();
      actions.toggleSidebarCollapse();
      return;
    }

    // ── Omnibox / Address Bar ──────────────────────────────────────────────────
    // Ctrl+L, Alt+D, F6: Focus address bar
    if ((mod && !shift && !alt && key === "l") || (alt && !mod && key === "d") || input.key === "F6") {
      event.preventDefault();
      actions.focusOmnibox();
      return;
    }

    // ── Navigation ────────────────────────────────────────────────────────────
    // Alt+Left / Cmd+Left: Back
    if ((alt && input.key === "ArrowLeft") || (process.platform === "darwin" && mod && input.key === "ArrowLeft")) {
      event.preventDefault();
      actions.goBack();
      return;
    }

    // Alt+Right / Cmd+Right: Forward
    if ((alt && input.key === "ArrowRight") || (process.platform === "darwin" && mod && input.key === "ArrowRight")) {
      event.preventDefault();
      actions.goForward();
      return;
    }

    // Ctrl+Shift+R / Ctrl+F5: Hard reload
    if ((mod && shift && key === "r") || (mod && input.key === "F5")) {
      event.preventDefault();
      actions.reloadHard();
      return;
    }

    // Ctrl+R / F5: Reload
    if ((mod && !shift && key === "r") || input.key === "F5") {
      event.preventDefault();
      actions.reload();
      return;
    }

    // Alt+Home: Go home / new tab
    if (alt && input.key === "Home") {
      event.preventDefault();
      actions.goHome();
      return;
    }

    // ── Page Operations & Tools ───────────────────────────────────────────────
    // Ctrl+F: Find in page
    if (mod && !shift && key === "f") {
      event.preventDefault();
      actions.openFind();
      return;
    }

    // Ctrl+D: Bookmark page
    if (mod && !shift && key === "d") {
      event.preventDefault();
      actions.toggleBookmarkCurrent();
      return;
    }

    // Ctrl+H: Open History
    if (mod && !shift && key === "h") {
      event.preventDefault();
      actions.openHistory();
      return;
    }

    // Ctrl+B / Ctrl+Shift+O: Open Bookmarks
    if ((mod && !shift && key === "b") || (mod && shift && key === "o")) {
      event.preventDefault();
      actions.openBookmarks();
      return;
    }

    // Ctrl+\: Toggle split view
    if (mod && key === "\\") {
      event.preventDefault();
      actions.toggleSplit();
      return;
    }

    // F11 or Ctrl+Shift+F: Fullscreen / Zen mode
    if (input.key === "F11" || (mod && shift && key === "f")) {
      event.preventDefault();
      actions.toggleChrome();
      return;
    }

    // ── Zoom ──────────────────────────────────────────────────────────────────
    if (mod && (key === "=" || key === "+")) { event.preventDefault(); actions.zoomIn();    return; }
    if (mod && key === "-")                  { event.preventDefault(); actions.zoomOut();   return; }
    if (mod && key === "0")                  { event.preventDefault(); actions.zoomReset(); return; }

    // ── Escape ────────────────────────────────────────────────────────────────
    if (key === "escape") {
      actions.escape();
      return;
    }
  });
}

module.exports = { registerShortcuts };
