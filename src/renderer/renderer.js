const workspaceSwitcherEl = document.getElementById("workspace-switcher");
const tabListEl = document.getElementById("tab-list");
const sidebarEl = document.getElementById("sidebar");
const adblockCountEl = document.getElementById("adblock-count");
const emptyStateEl = document.getElementById("empty-state");

const omniboxOverlay = document.getElementById("omnibox-overlay");
const omniboxInput = document.getElementById("omnibox-input");
const omniboxBackdrop = document.getElementById("omnibox-backdrop");

const glanceChrome = document.getElementById("glance-chrome");
const glanceBackdrop = document.getElementById("glance-backdrop");
const glanceTitle = document.getElementById("glance-title");
const glancePromoteBtn = document.getElementById("glance-promote");
const glanceCloseBtn = document.getElementById("glance-close");

let lastState = null;

// ------------------------------------------------------------- rendering --

function render(state) {
  lastState = state;

  sidebarEl.classList.toggle("hidden", !state.chromeVisible);

  // workspaces
  workspaceSwitcherEl.innerHTML = "";
  for (const ws of state.workspaces) {
    const pill = document.createElement("div");
    pill.className = "workspace-pill" + (ws.id === state.activeWorkspaceId ? " active" : "");
    pill.textContent = ws.name;
    if (ws.id === state.activeWorkspaceId) pill.style.background = ws.color;
    pill.addEventListener("click", () => window.veil.switchWorkspace(ws.id));
    workspaceSwitcherEl.appendChild(pill);
  }

  // tabs for the active workspace
  const tabs = state.tabsByWorkspace[state.activeWorkspaceId] || [];
  tabListEl.innerHTML = "";
  for (const tab of tabs) {
    const paneIdx = state.panes.indexOf(tab.id);
    const row = document.createElement("div");
    row.className = "tab-row" +
      (tab.live ? " live" : "") +
      (paneIdx !== -1 ? " in-pane" : "") +
      (paneIdx === state.focusedPane ? " focused-pane" : "");

    const dot = document.createElement("div");
    dot.className = "tab-favicon";
    row.appendChild(dot);

    const title = document.createElement("div");
    title.className = "tab-title";
    title.textContent = tab.title || tab.url;
    row.appendChild(title);

    const close = document.createElement("div");
    close.className = "tab-close";
    close.textContent = "\u2715";
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      window.veil.closeTab(tab.id);
    });
    row.appendChild(close);

    row.addEventListener("click", () => window.veil.activateTab(tab.id));
    tabListEl.appendChild(row);
  }

  adblockCountEl.textContent = `${state.adblock.blocked} blocked`;
  emptyStateEl.style.display = tabs.length ? "none" : "flex";

  // glance chrome
  if (state.glance) {
    glanceChrome.classList.remove("hidden");
    glanceTitle.textContent = state.glance.title || state.glance.url;
  } else {
    glanceChrome.classList.add("hidden");
  }
}

window.veil.onState(render);

// -------------------------------------------------------------- omnibox --

function openOmnibox() {
  omniboxOverlay.classList.remove("hidden");
  omniboxInput.value = (lastState && lastState.glance) ? "" : "";
  omniboxInput.focus();
  window.veil.openOmnibox();
}

function closeOmnibox() {
  omniboxOverlay.classList.add("hidden");
  omniboxInput.blur();
  window.veil.closeOmnibox();
}

window.veil.onFocusOmnibox(openOmnibox);

omniboxBackdrop.addEventListener("click", closeOmnibox);

omniboxInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeOmnibox();
  } else if (e.key === "Enter") {
    const value = omniboxInput.value.trim();
    if (value) window.veil.navigate(value);
    closeOmnibox();
  }
});

// ---------------------------------------------------------------- glance --

glanceBackdrop.addEventListener("click", () => window.veil.closeGlance());
glanceCloseBtn.addEventListener("click", () => window.veil.closeGlance());
glancePromoteBtn.addEventListener("click", () => window.veil.promoteGlance());

// --------------------------------------------------------------- buttons --

document.getElementById("new-tab-btn").addEventListener("click", () => window.veil.newTab());
document.getElementById("new-workspace-btn").addEventListener("click", () => {
  const name = prompt("Workspace name");
  if (name) window.veil.newWorkspace(name);
});

// Global Escape also closes the omnibox even if focus somehow isn't on the
// input (defensive — the main-process shortcut only handles Glance).
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !omniboxOverlay.classList.contains("hidden")) {
    closeOmnibox();
  }
});
