// ── DOM refs ──────────────────────────────────────────────────────────────────
const workspaceSwitcherEl = document.getElementById("workspace-switcher");
const tabListEl           = document.getElementById("tab-list");
const sidebarEl           = document.getElementById("sidebar");
const adblockCountEl      = document.getElementById("adblock-count");

const omniboxOverlay     = document.getElementById("omnibox-overlay");
const omniboxInput       = document.getElementById("omnibox-input");
const omniboxBackdrop    = document.getElementById("omnibox-backdrop");
const omniboxSuggestions = document.getElementById("omnibox-suggestions");

const glanceChrome    = document.getElementById("glance-chrome");
const glanceBackdrop  = document.getElementById("glance-backdrop");
const glanceTitle     = document.getElementById("glance-title");
const glancePromoteBtn = document.getElementById("glance-promote");
const glanceCloseBtn  = document.getElementById("glance-close");

const settingsModal    = document.getElementById("settings-modal");
const settingsBackdrop = document.getElementById("settings-backdrop");
const settingsCloseBtn = document.getElementById("settings-close");
const settingsResetBtn = document.getElementById("settings-reset");

// ── State ─────────────────────────────────────────────────────────────────────
let lastState          = null;
let suggestionIndex    = -1;
let currentSuggestions = [];

// ── Rendering ─────────────────────────────────────────────────────────────────

function render(state) {
  lastState = state;
  sidebarEl.classList.toggle("hidden", !state.chromeVisible);

  // Workspaces
  workspaceSwitcherEl.innerHTML = "";
  for (const ws of state.workspaces) {
    const pill = document.createElement("div");
    pill.className = "workspace-pill" + (ws.id === state.activeWorkspaceId ? " active" : "");
    pill.textContent = ws.name;
    if (ws.id === state.activeWorkspaceId) pill.style.background = ws.color;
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
      (tab.live   ? " live"          : "") +
      (paneIdx !== -1 ? " in-pane"   : "") +
      (paneIdx === state.focusedPane ? " focused-pane" : "");

    // Favicon dot
    const dot = document.createElement("div");
    dot.className = "tab-favicon";
    if (tab.favicon) {
      dot.style.backgroundImage = `url(${tab.favicon})`;
      dot.style.backgroundSize  = "cover";
      dot.style.backgroundColor = "transparent";
    }
    row.appendChild(dot);

    const titleEl = document.createElement("div");
    titleEl.className   = "tab-title";
    titleEl.textContent = tab.title || tab.url;
    row.appendChild(titleEl);

    const closeEl = document.createElement("div");
    closeEl.className   = "tab-close";
    closeEl.textContent = "\u2715";
    closeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      window.veil.closeTab(tab.id);
    });
    row.appendChild(closeEl);

    row.addEventListener("click", () => window.veil.activateTab(tab.id));
    tabListEl.appendChild(row);
  }

  adblockCountEl.textContent = `${state.adblock.blocked} blocked`;
  const emptyStateEl = document.getElementById("empty-state");
  if (emptyStateEl) emptyStateEl.style.display = tabs.length ? "none" : "flex";

  // Glance chrome
  if (state.glance) {
    glanceChrome.classList.remove("hidden");
    glanceTitle.textContent = state.glance.title || state.glance.url;
  } else {
    glanceChrome.classList.add("hidden");
  }
}

window.veil.onState(render);

// ── Omnibox with history suggestions ─────────────────────────────────────────

function openOmnibox() {
  omniboxOverlay.classList.remove("hidden");
  omniboxInput.value = "";
  omniboxSuggestions.innerHTML = "";
  suggestionIndex    = -1;
  currentSuggestions = [];
  omniboxInput.focus();
  window.veil.openOmnibox();
  _loadSuggestions(""); // pre-load recent
}

function closeOmnibox() {
  omniboxOverlay.classList.add("hidden");
  omniboxInput.blur();
  window.veil.closeOmnibox();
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

    const titleEl = document.createElement("div");
    titleEl.className   = "suggestion-title";
    titleEl.textContent = item.title || item.url;

    const urlEl = document.createElement("div");
    urlEl.className   = "suggestion-url";
    urlEl.textContent = item.url;

    div.appendChild(titleEl);
    div.appendChild(urlEl);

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

// ── Glance ────────────────────────────────────────────────────────────────────

glanceBackdrop.addEventListener("click",  () => window.veil.closeGlance());
glanceCloseBtn.addEventListener("click",  () => window.veil.closeGlance());
glancePromoteBtn.addEventListener("click",() => window.veil.promoteGlance());

// ── Sidebar buttons ───────────────────────────────────────────────────────────

document.getElementById("new-tab-btn").addEventListener("click", () => window.veil.newTab());
document.getElementById("new-workspace-btn").addEventListener("click", () => {
  const name = prompt("Workspace name");
  if (name) window.veil.newWorkspace(name);
});

// ── Settings modal ────────────────────────────────────────────────────────────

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
  document.getElementById("setting-accent-color").value     = s.accentColor;
  document.getElementById("setting-sidebar-width").value    = s.sidebarWidth;
  document.getElementById("setting-adblock").checked        = s.adBlockEnabled;
  document.getElementById("setting-redirect").checked       = s.redirectPreventionEnabled;
  document.getElementById("setting-strip-tracking").checked = s.stripTrackingParams;
  document.getElementById("setting-glance-trigger").value   = s.glanceTrigger;
  document.getElementById("setting-max-webviews").value     = s.maxActiveWebviews;
  document.getElementById("setting-hibernate").value        = s.hibernateAfterMinutes;
}

// Auto-save on change for every input/select inside the settings panel
[
  { id: "setting-accent-color",    key: "accentColor",              type: "value"   },
  { id: "setting-sidebar-width",   key: "sidebarWidth",             type: "number"  },
  { id: "setting-adblock",         key: "adBlockEnabled",           type: "checked" },
  { id: "setting-redirect",        key: "redirectPreventionEnabled", type: "checked" },
  { id: "setting-strip-tracking",  key: "stripTrackingParams",      type: "checked" },
  { id: "setting-glance-trigger",  key: "glanceTrigger",            type: "value"   },
  { id: "setting-max-webviews",    key: "maxActiveWebviews",        type: "number"  },
  { id: "setting-hibernate",       key: "hibernateAfterMinutes",    type: "number"  },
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

// ── Global keyboard shortcuts ─────────────────────────────────────────────────

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!omniboxOverlay.classList.contains("hidden")) closeOmnibox();
    if (!settingsModal.classList.contains("hidden"))  closeSettings();
  }
});
