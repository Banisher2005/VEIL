// ── DOM Element References ───────────────────────────────────────────────────
const sidebarEl          = document.getElementById("sidebar");
const sidebarToggleBtn   = document.getElementById("sidebar-toggle-btn");
const workspaceDockEl    = document.getElementById("workspace-dock");
const addWorkspaceBtn    = document.getElementById("add-workspace-btn");
const tabListEl          = document.getElementById("tab-list");
const newTabBtn          = document.getElementById("new-tab-btn");
const historyNavBtn      = document.getElementById("history-nav-btn");
const bookmarksNavBtn    = document.getElementById("bookmarks-nav-btn");
const settingsBtn        = document.getElementById("settings-btn");
const emptyStateEl       = document.getElementById("empty-state");

// Top Nav Controls
const navBackBtn         = document.getElementById("nav-back");
const navForwardBtn      = document.getElementById("nav-forward");
const navReloadBtn       = document.getElementById("nav-reload");
const navHomeBtn         = document.getElementById("nav-home");
const splitViewBtn       = document.getElementById("split-view-btn");
const zenModeBtn         = document.getElementById("zen-mode-btn");

// Window Controls
const winMinBtn          = document.getElementById("win-min");
const winMaxBtn          = document.getElementById("win-max");
const winCloseBtn        = document.getElementById("win-close");

// Omnibox
const omniboxPill        = document.getElementById("omnibox-pill");
const omniboxDisplay     = document.getElementById("omnibox-display");
const omniboxField       = document.getElementById("omnibox-field");
const omniboxDropdown    = document.getElementById("omnibox-dropdown");
const autocompleteList   = document.getElementById("autocomplete-list");
const bookmarkBtn        = document.getElementById("bookmark-btn");
const zoomBadge          = document.getElementById("zoom-badge");
const braveShieldBtn     = document.getElementById("brave-shield-btn");
const shieldCount        = document.getElementById("shield-count");

// Brave Shield Panel
const shieldPanel        = document.getElementById("shield-panel");
const shieldMetricBlocked= document.getElementById("shield-metric-blocked");
const shieldToggleAdblock= document.getElementById("shield-toggle-adblock");
const shieldToggleRedirect = document.getElementById("shield-toggle-redirect");
const shieldToggleStrip  = document.getElementById("shield-toggle-strip");

// Workspace Modal
const workspaceModal     = document.getElementById("workspace-modal");
const workspaceBackdrop  = document.getElementById("workspace-backdrop");
const workspaceNameInput = document.getElementById("workspace-name-input");
const workspacePalette   = document.getElementById("workspace-color-palette");
const workspaceSubmitBtn = document.getElementById("workspace-submit-btn");
const workspaceCancelBtn = document.getElementById("workspace-cancel-btn");

// History Modal
const historyModal       = document.getElementById("history-modal");
const historyBackdrop    = document.getElementById("history-backdrop");
const historyCloseBtn    = document.getElementById("history-close-btn");
const historyClearBtn    = document.getElementById("history-clear-btn");
const historySearchInput = document.getElementById("history-search-input");
const historyList        = document.getElementById("history-list");

// Bookmarks Modal
const bookmarksModal     = document.getElementById("bookmarks-modal");
const bookmarksBackdrop  = document.getElementById("bookmarks-backdrop");
const bookmarksCloseBtn  = document.getElementById("bookmarks-close-btn");
const bookmarksSearchInput = document.getElementById("bookmarks-search-input");
const bookmarksList      = document.getElementById("bookmarks-list");

// Settings Modal
const settingsModal      = document.getElementById("settings-modal");
const settingsBackdrop   = document.getElementById("settings-backdrop");
const settingsCloseBtn   = document.getElementById("settings-close-btn");
const settingsResetBtn   = document.getElementById("settings-reset-btn");

// Find Bar
const findBar            = document.getElementById("find-bar");
const findInput          = document.getElementById("find-input");
const findCount          = document.getElementById("find-count");
const findPrev           = document.getElementById("find-prev");
const findNext           = document.getElementById("find-next");
const findClose          = document.getElementById("find-close");

// Glance
const glanceChrome       = document.getElementById("glance-chrome");
const glanceBackdrop     = document.getElementById("glance-backdrop");
const glanceTitle        = document.getElementById("glance-title");
const glancePromoteBtn   = document.getElementById("glance-promote");
const glanceCloseBtn     = document.getElementById("glance-close");

// Downloads
const downloadToasts     = document.getElementById("download-toasts");

// ── Application State ────────────────────────────────────────────────────────
let currentState       = null;
let currentSuggestions = [];
let suggestionIndex    = -1;
let selectedColor      = "#a78bfa";
let isOmniboxEditing   = false;

// Overlay Helper (Keeps HTML modals visible above native BrowserView)
function isAnyModalOrOverlayOpen() {
  return (
    !workspaceModal.classList.contains("hidden") ||
    !historyModal.classList.contains("hidden") ||
    !bookmarksModal.classList.contains("hidden") ||
    !settingsModal.classList.contains("hidden") ||
    !shieldPanel.classList.contains("hidden") ||
    !omniboxDropdown.classList.contains("hidden") ||
    isOmniboxEditing
  );
}

function checkAndRestoreOverlay() {
  window.veil.setOverlayActive(isAnyModalOrOverlayOpen());
}

// ── Window Controls ───────────────────────────────────────────────────────────
winMinBtn.addEventListener("click",   () => window.veil.winMinimize());
winMaxBtn.addEventListener("click",   () => window.veil.winMaximize());
winCloseBtn.addEventListener("click", () => window.veil.winClose());

// ── Main State Listener & Renderer ───────────────────────────────────────────
function render(state) {
  currentState = state;

  // Sidebar collapse
  sidebarEl.classList.toggle("collapsed", !!state.sidebarCollapsed);
  sidebarEl.style.display = state.chromeVisible ? "flex" : "none";
  document.getElementById("top-navbar").style.display = state.chromeVisible ? "flex" : "none";

  // Render Workspaces Dock
  workspaceDockEl.innerHTML = "";
  for (const ws of state.workspaces) {
    const chip = document.createElement("div");
    const isActive = ws.id === state.activeWorkspaceId;
    chip.className = "workspace-chip" + (isActive ? " active" : "");
    chip.title = `${ws.name} (Right-click to delete)`;

    const dot = document.createElement("span");
    dot.className = "ws-color-dot";
    dot.style.background = ws.color || "#a78bfa";
    chip.appendChild(dot);

    const label = document.createElement("span");
    label.textContent = ws.name;
    chip.appendChild(label);

    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAllModals();
      window.veil.switchWorkspace(ws.id);
    });

    chip.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (state.workspaces.length > 1) {
        if (confirm(`Delete workspace "${ws.name}"?`)) {
          window.veil.deleteWorkspace(ws.id);
        }
      }
    });

    workspaceDockEl.appendChild(chip);
  }

  // Render Vertical Tabs
  const currentTabs = (state.tabsByWorkspace && state.tabsByWorkspace[state.activeWorkspaceId]) || [];
  tabListEl.innerHTML = "";

  for (const tab of currentTabs) {
    const card = document.createElement("div");
    const paneIdx = state.panes.indexOf(tab.id);
    const isFocused = paneIdx === state.focusedPane;
    card.className = "tab-card" + (isFocused ? " active-tab" : "");

    // Tab Icon
    if (tab.loading) {
      const spinner = document.createElement("div");
      spinner.className = "tab-card-spinner";
      card.appendChild(spinner);
    } else if (tab.favicon) {
      const icon = document.createElement("div");
      icon.className = "tab-card-icon";
      icon.style.backgroundImage = `url(${tab.favicon})`;
      card.appendChild(icon);
    } else {
      const fallback = document.createElement("div");
      fallback.className = "tab-card-fallback-icon";
      fallback.textContent = (tab.title || "T").charAt(0).toUpperCase();
      card.appendChild(fallback);
    }

    // Title
    const title = document.createElement("div");
    title.className = "tab-card-title";
    title.textContent = tab.title || (tab.url && tab.url.includes("newtab.html") ? "New Tab" : tab.url) || "New Tab";
    card.appendChild(title);

    // Close button
    const closeBtn = document.createElement("div");
    closeBtn.className = "tab-close-btn";
    closeBtn.innerHTML = "&#x2715;";
    closeBtn.title = "Close Tab (Ctrl+W)";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.veil.closeTab(tab.id);
    });
    card.appendChild(closeBtn);

    card.addEventListener("click", () => {
      closeAllModals();
      window.veil.activateTab(tab.id);
    });
    tabListEl.appendChild(card);
  }

  // Empty state splash
  emptyStateEl.style.display = currentTabs.length === 0 ? "flex" : "none";

  // Top Nav controls state
  navBackBtn.disabled    = !state.canGoBack;
  navForwardBtn.disabled = !state.canGoForward;

  // Zoom indicator
  const zoomFactor = state.zoom || 1.0;
  if (zoomFactor !== 1.0) {
    zoomBadge.textContent = `${Math.round(zoomFactor * 100)}%`;
    zoomBadge.classList.remove("hidden");
  } else {
    zoomBadge.classList.add("hidden");
  }

  // Brave Shield Stats
  const blockedCount = (state.adblock && state.adblock.blocked) || 0;
  shieldCount.textContent = blockedCount;
  shieldMetricBlocked.textContent = blockedCount;

  // Omnibox Display
  if (!isOmniboxEditing) {
    const rawUrl = state.currentUrl || "";
    if (!rawUrl || rawUrl.includes("newtab.html")) {
      omniboxDisplay.textContent = "Search or enter web address";
    } else {
      try {
        const parsed = new URL(rawUrl);
        omniboxDisplay.textContent = parsed.hostname + (parsed.pathname === "/" ? "" : parsed.pathname);
      } catch (_) {
        omniboxDisplay.textContent = rawUrl;
      }
    }
  }

  // Bookmark Star State
  const activeUrl = state.currentUrl || "";
  if (activeUrl && !activeUrl.includes("newtab.html")) {
    window.veil.bookmarkCheck(activeUrl).then((isBookmarked) => {
      bookmarkBtn.classList.toggle("bookmarked", isBookmarked);
    });
  } else {
    bookmarkBtn.classList.remove("bookmarked");
  }

  // Glance Overlay
  if (state.glance) {
    glanceChrome.classList.remove("hidden");
    glanceTitle.textContent = state.glance.title || state.glance.url;
  } else {
    glanceChrome.classList.add("hidden");
  }
}

window.veil.onState(render);

// ── Top Nav Buttons ───────────────────────────────────────────────────────────
navBackBtn.addEventListener("click",    () => window.veil.goBack());
navForwardBtn.addEventListener("click", () => window.veil.goForward());
navReloadBtn.addEventListener("click",  () => window.veil.reload());
navHomeBtn.addEventListener("click",    () => window.veil.goHome());
splitViewBtn.addEventListener("click",  () => window.veil.toggleSplit());
zenModeBtn.addEventListener("click",    () => window.veil.toggleChrome());

// Sidebar toggle button
sidebarToggleBtn.addEventListener("click", () => window.veil.toggleSidebarCollapse());

// New Tab button
newTabBtn.addEventListener("click", () => window.veil.newTab());

// ── Omnibox Interactions ──────────────────────────────────────────────────────
function activateOmnibox() {
  isOmniboxEditing = true;
  omniboxPill.classList.add("editing");
  const rawUrl = (currentState && currentState.currentUrl) || "";
  omniboxField.value = (!rawUrl || rawUrl.includes("newtab.html")) ? "" : rawUrl;
  window.veil.setOverlayActive(true);
  omniboxField.focus();
  omniboxField.select();
  loadOmniboxSuggestions(omniboxField.value);
}

function deactivateOmnibox() {
  isOmniboxEditing = false;
  omniboxPill.classList.remove("editing");
  omniboxDropdown.classList.add("hidden");
  omniboxField.blur();
  checkAndRestoreOverlay();
}

omniboxPill.addEventListener("click", (e) => {
  if (e.target.closest("#brave-shield-btn") || e.target.closest("#bookmark-btn") || e.target.closest("#zoom-badge")) {
    return;
  }
  if (!isOmniboxEditing) activateOmnibox();
});

window.veil.onFocusOmnibox(activateOmnibox);

// Autocomplete suggestions
function loadOmniboxSuggestions(query) {
  const trimmed = query.trim();
  window.veil.queryOmnibox(trimmed).then((results) => {
    currentSuggestions = [];

    if (trimmed) {
      currentSuggestions.push({
        type: "search",
        title: `Search Google for "${trimmed}"`,
        url: `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
      });

      if (trimmed.includes(".") && !trimmed.includes(" ")) {
        const directUrl = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
        currentSuggestions.push({
          type: "navigate",
          title: `Go to ${directUrl}`,
          url: directUrl,
        });
      }
    }

    (results || []).forEach((item) => {
      currentSuggestions.push({
        type: "history",
        title: item.title || item.url,
        url: item.url,
        visits: item.visitCount,
      });
    });

    renderSuggestionsDropdown();
  });
}

function renderSuggestionsDropdown() {
  if (!currentSuggestions.length) {
    omniboxDropdown.classList.add("hidden");
    return;
  }

  autocompleteList.innerHTML = "";
  currentSuggestions.slice(0, 7).forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "dropdown-item" + (index === suggestionIndex ? " selected" : "");

    const icon = document.createElement("div");
    icon.className = "dropdown-item-icon";
    if (item.type === "search") {
      icon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
    } else if (item.type === "navigate") {
      icon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
    } else {
      icon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
    }
    row.appendChild(icon);

    const content = document.createElement("div");
    content.className = "dropdown-item-content";
    const title = document.createElement("div");
    title.className = "dropdown-item-title";
    title.textContent = item.title;
    const sub = document.createElement("div");
    sub.className = "dropdown-item-sub";
    sub.textContent = item.url;
    content.appendChild(title);
    content.appendChild(sub);
    row.appendChild(content);

    row.addEventListener("mousedown", (e) => {
      e.preventDefault();
      window.veil.navigate(item.url);
      deactivateOmnibox();
    });

    autocompleteList.appendChild(row);
  });

  omniboxDropdown.classList.remove("hidden");
}

omniboxField.addEventListener("input", (e) => {
  suggestionIndex = -1;
  loadOmniboxSuggestions(e.target.value);
});

omniboxField.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    deactivateOmnibox();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const selected = currentSuggestions[suggestionIndex];
    const val = omniboxField.value.trim();
    if (selected) {
      window.veil.navigate(selected.url);
    } else if (val) {
      window.veil.navigate(val);
    }
    deactivateOmnibox();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    suggestionIndex = Math.min(suggestionIndex + 1, currentSuggestions.length - 1);
    renderSuggestionsDropdown();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    suggestionIndex = Math.max(suggestionIndex - 1, -1);
    renderSuggestionsDropdown();
  }
});

// Bookmark button inside omnibox
bookmarkBtn.addEventListener("click", () => {
  const url = (currentState && currentState.currentUrl) || "";
  const title = (currentState && currentState.currentTitle) || url;
  if (url && !url.includes("newtab.html")) {
    window.veil.bookmarkToggle(url, title);
  }
});

window.veil.onBookmarkState((bs) => {
  if (currentState && bs.url === currentState.currentUrl) {
    bookmarkBtn.classList.toggle("bookmarked", bs.isBookmarked);
  }
});

zoomBadge.addEventListener("click", () => window.veil.setZoom(1.0));

// ── Brave Shield Panel ───────────────────────────────────────────────────────
braveShieldBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willShow = shieldPanel.classList.contains("hidden");
  if (willShow) {
    shieldPanel.classList.remove("hidden");
    window.veil.setOverlayActive(true);
  } else {
    shieldPanel.classList.add("hidden");
    checkAndRestoreOverlay();
  }
});

document.addEventListener("click", (e) => {
  if (!shieldPanel.contains(e.target) && e.target !== braveShieldBtn) {
    if (!shieldPanel.classList.contains("hidden")) {
      shieldPanel.classList.add("hidden");
      checkAndRestoreOverlay();
    }
  }
  if (!omniboxPill.contains(e.target) && !omniboxDropdown.contains(e.target)) {
    if (isOmniboxEditing) deactivateOmnibox();
  }
});

shieldToggleAdblock.addEventListener("change", (e) => {
  window.veil.setSetting("adBlockEnabled", e.target.checked);
});
shieldToggleRedirect.addEventListener("change", (e) => {
  window.veil.setSetting("redirectPreventionEnabled", e.target.checked);
});
shieldToggleStrip.addEventListener("change", (e) => {
  window.veil.setSetting("stripTrackingParams", e.target.checked);
});

// ── Create Workspace Modal ───────────────────────────────────────────────────
addWorkspaceBtn.addEventListener("click", () => {
  workspaceNameInput.value = "";
  workspaceModal.classList.remove("hidden");
  window.veil.setOverlayActive(true);
  workspaceNameInput.focus();
});

workspaceCancelBtn.addEventListener("click", closeWorkspaceModal);
workspaceBackdrop.addEventListener("click",  closeWorkspaceModal);

function closeWorkspaceModal() {
  workspaceModal.classList.add("hidden");
  checkAndRestoreOverlay();
}

workspacePalette.querySelectorAll(".color-dot").forEach((dot) => {
  dot.addEventListener("click", () => {
    workspacePalette.querySelectorAll(".color-dot").forEach((d) => d.classList.remove("selected"));
    dot.classList.add("selected");
    selectedColor = dot.dataset.color;
  });
});

function submitNewWorkspace() {
  const name = workspaceNameInput.value.trim() || `Workspace ${(currentState && currentState.workspaces.length + 1) || 1}`;
  window.veil.newWorkspace(name, selectedColor);
  closeWorkspaceModal();
}

workspaceSubmitBtn.addEventListener("click", submitNewWorkspace);
workspaceNameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitNewWorkspace();
  if (e.key === "Escape") closeWorkspaceModal();
});

// ── History Modal ───────────────────────────────────────────────────────────
historyNavBtn.addEventListener("click", openHistoryModal);
historyCloseBtn.addEventListener("click", closeHistoryModal);
historyBackdrop.addEventListener("click", closeHistoryModal);
window.veil.onOpenHistory(openHistoryModal);

function openHistoryModal() {
  historyModal.classList.remove("hidden");
  window.veil.setOverlayActive(true);
  historySearchInput.value = "";
  historySearchInput.focus();
  loadHistoryList("");
}

function closeHistoryModal() {
  historyModal.classList.add("hidden");
  checkAndRestoreOverlay();
}

historySearchInput.addEventListener("input", (e) => loadHistoryList(e.target.value));

function loadHistoryList(query) {
  window.veil.getHistory().then((entries) => {
    const q = (query || "").toLowerCase().trim();
    const filtered = (entries || []).filter((item) =>
      !q || (item.title && item.title.toLowerCase().includes(q)) || (item.url && item.url.toLowerCase().includes(q))
    );

    historyList.innerHTML = "";
    if (!filtered.length) {
      historyList.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:24px;">No history entries found.</div>`;
      return;
    }

    filtered.forEach((item) => {
      const row = document.createElement("div");
      row.className = "list-row";

      const info = document.createElement("div");
      info.className = "list-row-info";
      const title = document.createElement("div");
      title.className = "list-row-title";
      title.textContent = item.title || item.url;
      const url = document.createElement("div");
      url.className = "list-row-url";
      url.textContent = item.url;
      info.appendChild(title);
      info.appendChild(url);

      info.addEventListener("click", () => {
        closeHistoryModal();
        window.veil.navigate(item.url);
      });

      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn";
      delBtn.innerHTML = "&#x2715;";
      delBtn.title = "Delete item";
      delBtn.addEventListener("click", () => {
        window.veil.deleteHistoryItem(item.url);
        row.remove();
      });

      row.appendChild(info);
      row.appendChild(delBtn);
      historyList.appendChild(row);
    });
  });
}

historyClearBtn.addEventListener("click", () => {
  if (confirm("Clear entire browsing history?")) {
    window.veil.clearHistory();
    historyList.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:24px;">History cleared.</div>`;
  }
});

// ── Bookmarks Modal ─────────────────────────────────────────────────────────
bookmarksNavBtn.addEventListener("click", openBookmarksModal);
bookmarksCloseBtn.addEventListener("click", closeBookmarksModal);
bookmarksBackdrop.addEventListener("click", closeBookmarksModal);
window.veil.onOpenBookmarks(openBookmarksModal);

function openBookmarksModal() {
  bookmarksModal.classList.remove("hidden");
  window.veil.setOverlayActive(true);
  bookmarksSearchInput.value = "";
  bookmarksSearchInput.focus();
  loadBookmarksList("");
}

function closeBookmarksModal() {
  bookmarksModal.classList.add("hidden");
  checkAndRestoreOverlay();
}

bookmarksSearchInput.addEventListener("input", (e) => loadBookmarksList(e.target.value));

function loadBookmarksList(query) {
  window.veil.getBookmarks().then((items) => {
    const q = (query || "").toLowerCase().trim();
    const filtered = (items || []).filter((item) =>
      !q || (item.title && item.title.toLowerCase().includes(q)) || (item.url && item.url.toLowerCase().includes(q))
    );

    bookmarksList.innerHTML = "";
    if (!filtered.length) {
      bookmarksList.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:24px;">No bookmarks saved yet.</div>`;
      return;
    }

    filtered.forEach((item) => {
      const row = document.createElement("div");
      row.className = "list-row";

      const info = document.createElement("div");
      info.className = "list-row-info";
      const title = document.createElement("div");
      title.className = "list-row-title";
      title.textContent = item.title || item.url;
      const url = document.createElement("div");
      url.className = "list-row-url";
      url.textContent = item.url;
      info.appendChild(title);
      info.appendChild(url);

      info.addEventListener("click", () => {
        closeBookmarksModal();
        window.veil.navigate(item.url);
      });

      const delBtn = document.createElement("button");
      delBtn.className = "icon-btn";
      delBtn.innerHTML = "&#x2715;";
      delBtn.title = "Remove bookmark";
      delBtn.addEventListener("click", () => {
        window.veil.bookmarkToggle(item.url, item.title);
        row.remove();
      });

      row.appendChild(info);
      row.appendChild(delBtn);
      bookmarksList.appendChild(row);
    });
  });
}

// ── Settings Modal ───────────────────────────────────────────────────────────
settingsBtn.addEventListener("click", openSettingsModal);
settingsCloseBtn.addEventListener("click", closeSettingsModal);
settingsBackdrop.addEventListener("click", closeSettingsModal);

function openSettingsModal() {
  settingsModal.classList.remove("hidden");
  window.veil.setOverlayActive(true);
  window.veil.getSettings().then((s) => {
    if (!s) return;
    document.getElementById("setting-accent-color").value   = s.accentColor || "#a78bfa";
    document.getElementById("setting-sidebar-width").value  = s.sidebarWidth || 230;
    document.getElementById("setting-adblock").checked      = s.adBlockEnabled !== false;
    document.getElementById("setting-redirect").checked     = s.redirectPreventionEnabled !== false;
    document.getElementById("setting-strip-tracking").checked = s.stripTrackingParams !== false;
    document.getElementById("setting-glance-trigger").value = s.glanceTrigger || "alt";
  });
}

function closeSettingsModal() {
  settingsModal.classList.add("hidden");
  checkAndRestoreOverlay();
}

document.getElementById("setting-accent-color").addEventListener("change", (e) => {
  window.veil.setSetting("accentColor", e.target.value);
  document.documentElement.style.setProperty("--accent", e.target.value);
});
document.getElementById("setting-sidebar-width").addEventListener("change", (e) => {
  const val = parseInt(e.target.value, 10);
  window.veil.setSetting("sidebarWidth", val);
  document.documentElement.style.setProperty("--sidebar-width", `${val}px`);
});
document.getElementById("setting-adblock").addEventListener("change", (e) => {
  window.veil.setSetting("adBlockEnabled", e.target.checked);
});
document.getElementById("setting-redirect").addEventListener("change", (e) => {
  window.veil.setSetting("redirectPreventionEnabled", e.target.checked);
});
document.getElementById("setting-strip-tracking").addEventListener("change", (e) => {
  window.veil.setSetting("stripTrackingParams", e.target.checked);
});
document.getElementById("setting-glance-trigger").addEventListener("change", (e) => {
  window.veil.setSetting("glanceTrigger", e.target.value);
});

settingsResetBtn.addEventListener("click", () => {
  window.veil.resetSettings();
  openSettingsModal();
});

// ── Find Bar ─────────────────────────────────────────────────────────────────
let findQuery = "";
function openFindBar() {
  findBar.classList.remove("hidden");
  findInput.focus();
  findInput.select();
}
function closeFindBar() {
  findBar.classList.add("hidden");
  findInput.value = "";
  findCount.textContent = "";
  window.veil.findStop();
}

window.veil.onOpenFind(openFindBar);
findClose.addEventListener("click", closeFindBar);

findInput.addEventListener("input", (e) => {
  findQuery = e.target.value;
  window.veil.find(findQuery, true);
});

findInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeFindBar();
  else if (e.key === "Enter") {
    e.preventDefault();
    window.veil.findNext(findQuery, !e.shiftKey);
  }
});

findPrev.addEventListener("click", () => window.veil.findNext(findQuery, false));
findNext.addEventListener("click", () => window.veil.findNext(findQuery, true));

window.veil.onFindResult((result) => {
  findCount.textContent = result.matches > 0 ? `${result.activeMatchOrdinal}/${result.matches}` : "0";
});

// ── Glance Preview Controls ──────────────────────────────────────────────────
glanceBackdrop.addEventListener("click",   () => window.veil.closeGlance());
glanceCloseBtn.addEventListener("click",   () => window.veil.closeGlance());
glancePromoteBtn.addEventListener("click", () => window.veil.promoteGlance());

// ── Downloads Notifications ──────────────────────────────────────────────────
const activeDownloads = new Map();

window.veil.onDownloadStart((d) => {
  const toast = document.createElement("div");
  toast.className = "download-toast";
  toast.innerHTML = `
    <div class="dl-icon">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    </div>
    <div class="dl-info">
      <div class="dl-name">${escapeHtml(d.filename)}</div>
      <div class="dl-status">Starting download…</div>
      <div class="dl-progress-track"><div class="dl-progress-bar" style="width:0%"></div></div>
    </div>`;
  downloadToasts.appendChild(toast);
  activeDownloads.set(d.id, {
    toast,
    bar: toast.querySelector(".dl-progress-bar"),
    status: toast.querySelector(".dl-status"),
  });
});

window.veil.onDownloadProgress((d) => {
  const item = activeDownloads.get(d.id);
  if (!item) return;
  const pct = d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) : 0;
  item.bar.style.width = `${pct}%`;
  item.status.textContent = `${(d.receivedBytes / 1048576).toFixed(1)} MB / ${(d.totalBytes / 1048576).toFixed(1)} MB`;
});

window.veil.onDownloadDone((d) => {
  const item = activeDownloads.get(d.id);
  if (!item) return;
  item.bar.style.width = "100%";
  item.status.textContent = d.state === "completed" ? "Download complete ✓" : "Download failed";
  setTimeout(() => {
    item.toast.remove();
    activeDownloads.delete(d.id);
  }, 4000);
});

function escapeHtml(str) {
  return (str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Global Escape Key Listener
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeAllModals();
  }
});

window.veil.onEscape(closeAllModals);

function closeAllModals() {
  workspaceModal.classList.add("hidden");
  historyModal.classList.add("hidden");
  bookmarksModal.classList.add("hidden");
  settingsModal.classList.add("hidden");
  shieldPanel.classList.add("hidden");
  closeFindBar();
  deactivateOmnibox();
  window.veil.setOverlayActive(false);
  if (currentState && currentState.glance) window.veil.closeGlance();
}
