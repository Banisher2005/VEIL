// ── DOM References ─────────────────────────────────────────────────────────────
const workspaceSwitcherEl = document.getElementById("workspace-switcher");
const tabListEl           = document.getElementById("tab-list");
const sidebarEl           = document.getElementById("sidebar");
const adblockCountEl      = document.getElementById("adblock-count");
const emptyStateEl        = document.getElementById("empty-state");

const omniboxOverlay     = document.getElementById("omnibox-overlay");
const omniboxInput       = document.getElementById("omnibox-input");
const omniboxBackdrop    = document.getElementById("omnibox-backdrop");
const omniboxSuggestions = document.getElementById("omnibox-suggestions");
const omniboxBack        = document.getElementById("omnibox-back");
const omniboxForward     = document.getElementById("omnibox-forward");
const omniboxReload      = document.getElementById("omnibox-reload");
const omniboxBookmark    = document.getElementById("omnibox-bookmark");
const omniboxZoomLabel   = document.getElementById("omnibox-zoom-label");

const findBar     = document.getElementById("find-bar");
const findInput   = document.getElementById("find-input");
const findCount   = document.getElementById("find-count");
const findPrev    = document.getElementById("find-prev");
const findNext    = document.getElementById("find-next");
const findClose   = document.getElementById("find-close");

const glanceChrome     = document.getElementById("glance-chrome");
const glanceBackdrop   = document.getElementById("glance-backdrop");
const glanceTitle      = document.getElementById("glance-title");
const glancePromoteBtn = document.getElementById("glance-promote");
const glanceCloseBtn   = document.getElementById("glance-close");
const glanceBookmark   = document.getElementById("glance-bookmark");

const settingsModal    = document.getElementById("settings-modal");
const settingsBackdrop = document.getElementById("settings-backdrop");
const settingsCloseBtn = document.getElementById("settings-close");
const settingsResetBtn = document.getElementById("settings-reset");

const downloadToasts   = document.getElementById("download-toasts");

// ── State Variables ────────────────────────────────────────────────────────────
let lastState          = null;
let suggestionIndex    = -1;
let currentSuggestions = [];
let currentBookmarkUrl = "";   // URL currently shown in omnibox / glance

// ── Window Controls ───────────────────────────────────────────────────────────
document.getElementById("win-close").addEventListener("click",    () => window.veil.winClose());
document.getElementById("win-minimize").addEventListener("click", () => window.veil.winMinimize());
document.getElementById("win-maximize").addEventListener("click", () => window.veil.winMaximize());

// ── Rendering ──────────────────────────────────────────────────────────────────

function render(state) {
  lastState = state;
  sidebarEl.classList.toggle("hidden", !state.chromeVisible);

  // Workspaces
  workspaceSwitcherEl.innerHTML = "";
  for (const ws of state.workspaces) {
    const pill = document.createElement("div");
    const isActive = ws.id === state.activeWorkspaceId;
    pill.className = "workspace-pill" + (isActive ? " active" : "");
    const dot = document.createElement("span");
    dot.className = "workspace-dot";
    dot.style.background = ws.color || "#a78bfa";
    pill.appendChild(dot);
    const name = document.createElement("span");
    name.textContent = ws.name;
    pill.appendChild(name);
    pill.addEventListener("click", () => window.veil.switchWorkspace(ws.id));
    workspaceSwitcherEl.appendChild(pill);
  }

  // Tabs
  const tabs = state.tabsByWorkspace[state.activeWorkspaceId] || [];
  tabListEl.innerHTML = "";
  for (const tab of tabs) {
    const paneIdx = state.panes.indexOf(tab.id);
    const row = document.createElement("div");
    row.className = "tab-row" +
      (tab.live   ? " live"        : "") +
      (paneIdx !== -1 ? " in-pane" : "") +
      (paneIdx === state.focusedPane ? " focused-pane" : "");

    if (tab.loading) {
      const spinner = document.createElement("div");
      spinner.className = "tab-spinner";
      row.appendChild(spinner);
    } else if (tab.favicon) {
      const fav = document.createElement("div");
      fav.className = "tab-favicon";
      fav.style.backgroundImage = `url(${tab.favicon})`;
      row.appendChild(fav);
    } else {
      const fallback = document.createElement("div");
      fallback.className = "tab-favicon-fallback";
      fallback.textContent = (tab.title || "T").charAt(0).toUpperCase();
      row.appendChild(fallback);
    }

    const titleEl = document.createElement("div");
    titleEl.className   = "tab-title";
    titleEl.textContent = tab.title || tab.url;
    row.appendChild(titleEl);

    const closeEl = document.createElement("div");
    closeEl.className = "tab-close";
    closeEl.innerHTML = "&#x2715;";
    closeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      window.veil.closeTab(tab.id);
    });
    row.appendChild(closeEl);

    row.addEventListener("click", () => window.veil.activateTab(tab.id));
    tabListEl.appendChild(row);
  }

  adblockCountEl.textContent = `${state.adblock.blocked} blocked`;
  if (emptyStateEl) emptyStateEl.style.display = tabs.length ? "none" : "flex";

  // Glance chrome
  if (state.glance) {
    glanceChrome.classList.remove("hidden");
    glanceTitle.textContent = state.glance.title || state.glance.url;
  } else {
    glanceChrome.classList.add("hidden");
  }

  // Sync omnibox nav buttons state (if omnibox is open)
  if (!omniboxOverlay.classList.contains("hidden")) {
    _syncOmniboxNav(state);
  }
}

window.veil.onState(render);

// ── Omnibox & Search Suggestions ───────────────────────────────────────────────

function openOmnibox() {
  omniboxOverlay.classList.remove("hidden");
  // Pre-fill with current URL
  const url = (lastState && lastState.currentUrl) || "";
  omniboxInput.value = url;
  omniboxSuggestions.innerHTML = "";
  suggestionIndex    = -1;
  currentSuggestions = [];
  omniboxInput.select();
  window.veil.openOmnibox();
  _loadSuggestions(url);
  if (lastState) _syncOmniboxNav(lastState);

  // Check bookmark status
  currentBookmarkUrl = url;
  if (url) {
    window.veil.bookmarkCheck(url).then((isBookmarked) => {
      omniboxBookmark.classList.toggle("bookmarked", isBookmarked);
    });
  } else {
    omniboxBookmark.classList.remove("bookmarked");
  }
}

function closeOmnibox() {
  omniboxOverlay.classList.add("hidden");
  omniboxInput.blur();
  window.veil.closeOmnibox();
}

function _syncOmniboxNav(state) {
  omniboxBack.disabled    = !state.canGoBack;
  omniboxForward.disabled = !state.canGoForward;
  omniboxZoomLabel.textContent = Math.round((state.zoom || 1) * 100) + "%";
  omniboxZoomLabel.classList.toggle("zoomed", (state.zoom || 1) !== 1.0);
}

function _loadSuggestions(query) {
  window.veil.queryOmnibox(query).then((results) => {
    currentSuggestions = results;
    _renderSuggestions();
  });
}

function _renderSuggestions() {
  omniboxSuggestions.innerHTML = "";
  currentSuggestions.forEach((item, i) => {
    const div = document.createElement("div");
    div.className = "suggestion" + (i === suggestionIndex ? " selected" : "");

    const info = document.createElement("div");
    info.className = "suggestion-info";

    const titleEl = document.createElement("div");
    titleEl.className   = "suggestion-title";
    titleEl.textContent = item.title || item.url;

    const urlEl = document.createElement("div");
    urlEl.className   = "suggestion-url";
    urlEl.textContent = item.url;

    info.appendChild(titleEl);
    info.appendChild(urlEl);
    div.appendChild(info);

    if (item.visitCount) {
      const meta = document.createElement("div");
      meta.className = "suggestion-meta";
      meta.textContent = `${item.visitCount} visits`;
      div.appendChild(meta);
    }

    div.addEventListener("click", () => {
      window.veil.navigate(item.url);
      closeOmnibox();
    });
    omniboxSuggestions.appendChild(div);
  });
}

window.veil.onFocusOmnibox(openOmnibox);
omniboxBackdrop.addEventListener("click", closeOmnibox);

omniboxInput.addEventListener("input", (e) => {
  suggestionIndex = -1;
  _loadSuggestions(e.target.value);
});

omniboxInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeOmnibox();
  } else if (e.key === "Enter") {
    const selected = currentSuggestions[suggestionIndex];
    const value    = omniboxInput.value.trim();
    if (selected) {
      window.veil.navigate(selected.url);
    } else if (value) {
      window.veil.navigate(value);
    }
    closeOmnibox();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    suggestionIndex = Math.min(suggestionIndex + 1, currentSuggestions.length - 1);
    _renderSuggestions();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    suggestionIndex = Math.max(suggestionIndex - 1, -1);
    _renderSuggestions();
  }
});

// ── Omnibox Nav Buttons ────────────────────────────────────────────────────────
omniboxBack.addEventListener("click", () => {
  window.veil.goBack();
  closeOmnibox();
});
omniboxForward.addEventListener("click", () => {
  window.veil.goForward();
  closeOmnibox();
});
omniboxReload.addEventListener("click", () => {
  window.veil.reload();
  closeOmnibox();
});
omniboxBookmark.addEventListener("click", () => {
  const url   = currentBookmarkUrl || (lastState && lastState.currentUrl) || "";
  const title = (lastState && lastState.tabsByWorkspace &&
    Object.values(lastState.tabsByWorkspace).flat().find(t => t.url === url) || {}).title || url;
  if (!url) return;
  window.veil.bookmarkToggle(url, title);
});

// ── Bookmark State Updates ─────────────────────────────────────────────────────
window.veil.onBookmarkState((bs) => {
  if (bs.url === currentBookmarkUrl) {
    omniboxBookmark.classList.toggle("bookmarked", bs.isBookmarked);
  }
  if (lastState && lastState.glance && bs.url === lastState.glance.url) {
    glanceBookmark.classList.toggle("bookmarked", bs.isBookmarked);
  }
});

// Glance bookmark
glanceBookmark.addEventListener("click", () => {
  if (!lastState || !lastState.glance) return;
  const url   = lastState.glance.url;
  const title = lastState.glance.title || url;
  window.veil.bookmarkToggle(url, title);
});

// ── Find in Page ───────────────────────────────────────────────────────────────

let findQuery = "";

function openFind() {
  findBar.classList.remove("hidden");
  findInput.focus();
  findInput.select();
}

function closeFind() {
  findBar.classList.add("hidden");
  findInput.value = "";
  findCount.textContent = "";
  findQuery = "";
  window.veil.findStop();
}

window.veil.onOpenFind(openFind);

window.veil.onFindResult((result) => {
  if (result.matches === 0) {
    findCount.textContent = "No results";
    findCount.classList.add("no-results");
  } else {
    findCount.textContent = `${result.activeMatchOrdinal}/${result.matches}`;
    findCount.classList.remove("no-results");
  }
});

findInput.addEventListener("input", (e) => {
  findQuery = e.target.value;
  window.veil.find(findQuery, true);
  if (!findQuery) findCount.textContent = "";
});

findInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeFind();
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) {
      window.veil.findNext(findQuery, false);
    } else {
      window.veil.findNext(findQuery, true);
    }
  }
});

findPrev.addEventListener("click", () => window.veil.findNext(findQuery, false));
findNext.addEventListener("click", () => window.veil.findNext(findQuery, true));
findClose.addEventListener("click", closeFind);

// ── Download Toasts ────────────────────────────────────────────────────────────

const _activeToasts = new Map(); // id → {el, progressEl, statusEl}

window.veil.onDownloadStart((d) => {
  const toast = document.createElement("div");
  toast.className = "download-toast";
  toast.innerHTML = `
    <div class="dl-icon">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    </div>
    <div class="dl-info">
      <div class="dl-name">${_esc(d.filename)}</div>
      <div class="dl-status">Downloading…</div>
      <div class="dl-progress-track"><div class="dl-progress-bar" style="width:0%"></div></div>
    </div>`;
  downloadToasts.appendChild(toast);
  // Animate in
  requestAnimationFrame(() => toast.classList.add("visible"));

  _activeToasts.set(d.id, {
    el:          toast,
    progressEl:  toast.querySelector(".dl-progress-bar"),
    statusEl:    toast.querySelector(".dl-status"),
  });
});

window.veil.onDownloadProgress((d) => {
  const t = _activeToasts.get(d.id);
  if (!t) return;
  const pct = d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) : 0;
  t.progressEl.style.width = pct + "%";
  const mb = (d.receivedBytes / 1048576).toFixed(1);
  t.statusEl.textContent = d.totalBytes > 0
    ? `${mb} MB / ${(d.totalBytes / 1048576).toFixed(1)} MB`
    : `${mb} MB`;
});

window.veil.onDownloadDone((d) => {
  const t = _activeToasts.get(d.id);
  if (!t) return;
  t.progressEl.style.width = "100%";
  if (d.state === "completed") {
    t.statusEl.textContent = "Downloaded ✓";
    t.el.classList.add("dl-done");
  } else {
    t.statusEl.textContent = d.state === "cancelled" ? "Cancelled" : "Failed";
    t.el.classList.add("dl-error");
  }
  // Auto-dismiss after 4 s
  setTimeout(() => {
    t.el.classList.remove("visible");
    setTimeout(() => { t.el.remove(); _activeToasts.delete(d.id); }, 400);
  }, 4000);
});

function _esc(s) {
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

// ── Glance Overlay Controls ────────────────────────────────────────────────────
glanceBackdrop.addEventListener("click",   () => window.veil.closeGlance());
glanceCloseBtn.addEventListener("click",   () => window.veil.closeGlance());
glancePromoteBtn.addEventListener("click", () => window.veil.promoteGlance());

// ── Sidebar Action Buttons ─────────────────────────────────────────────────────
document.getElementById("new-tab-btn").addEventListener("click", () => window.veil.newTab());
document.getElementById("new-workspace-btn").addEventListener("click", () => {
  const name = prompt("Workspace name");
  if (name) window.veil.newWorkspace(name);
});

// ── Settings Modal & Events ────────────────────────────────────────────────────
document.getElementById("settings-btn").addEventListener("click", openSettings);
settingsCloseBtn.addEventListener("click",  closeSettings);
settingsBackdrop.addEventListener("click",  closeSettings);
settingsResetBtn.addEventListener("click", () => {
  window.veil.resetSettings();
  _populateSettings();
});

function openSettings() {
  settingsModal.classList.remove("hidden");
  _populateSettings();
}

function closeSettings() {
  settingsModal.classList.add("hidden");
}

async function _populateSettings() {
  const s = await window.veil.getSettings();
  if (!s) return;
  document.getElementById("setting-accent-color").value     = s.accentColor || "#a78bfa";
  document.getElementById("setting-sidebar-width").value    = s.sidebarWidth || 220;
  document.getElementById("setting-adblock").checked        = s.adBlockEnabled !== false;
  document.getElementById("setting-redirect").checked       = s.redirectPreventionEnabled !== false;
  document.getElementById("setting-strip-tracking").checked = s.stripTrackingParams !== false;
  document.getElementById("setting-glance-trigger").value   = s.glanceTrigger || "alt";
  document.getElementById("setting-max-webviews").value     = s.maxActiveWebviews || 5;
  document.getElementById("setting-hibernate").value        = s.hibernateAfterMinutes || 10;
}

[
  { id: "setting-accent-color",    key: "accentColor",               type: "value"   },
  { id: "setting-sidebar-width",   key: "sidebarWidth",              type: "number"  },
  { id: "setting-adblock",         key: "adBlockEnabled",            type: "checked" },
  { id: "setting-redirect",        key: "redirectPreventionEnabled",  type: "checked" },
  { id: "setting-strip-tracking",  key: "stripTrackingParams",       type: "checked" },
  { id: "setting-glance-trigger",  key: "glanceTrigger",             type: "value"   },
  { id: "setting-max-webviews",    key: "maxActiveWebviews",         type: "number"  },
  { id: "setting-hibernate",       key: "hibernateAfterMinutes",     type: "number"  },
].forEach(({ id, key, type }) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener("change", () => {
    let value;
    if (type === "checked") value = el.checked;
    else if (type === "number") value = parseInt(el.value, 10);
    else value = el.value;
    window.veil.setSetting(key, value);
  });
});

// ── Global Keyboard Shortcuts ──────────────────────────────────────────────────
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!findBar.classList.contains("hidden"))         { closeFind();     return; }
    if (!omniboxOverlay.classList.contains("hidden"))  { closeOmnibox();  return; }
    if (!settingsModal.classList.contains("hidden"))   { closeSettings(); return; }
  }
});

// Escape from main process (e.g. when BrowserView has focus)
window.veil.onEscape(() => {
  if (!findBar.classList.contains("hidden"))        closeFind();
  if (!omniboxOverlay.classList.contains("hidden")) closeOmnibox();
  if (lastState && lastState.glance)                window.veil.closeGlance();
});
