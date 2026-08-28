const fs = require("fs");
const path = require("path");

const DEFAULTS = {
  theme: "dark",
  accentColor: "#6ea8fe",
  zenModeAutoHide: true,
  zenModeAutoHideDelay: 3000,
  glanceTrigger: "alt",       // "alt" | "ctrl" | "shift"
  glanceWidth: 60,             // percent
  glanceHeight: 70,            // percent
  maxActiveWebviews: 5,
  hibernateAfterMinutes: 10,
  adBlockEnabled: true,
  redirectPreventionEnabled: true,
  stripTrackingParams: true,
  sidebarCollapsed: false,
  sidebarWidth: 220,
};

class Settings {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, "veil-settings.json");
    this.data = { ...DEFAULTS };
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(raw);
      this.data = { ...DEFAULTS, ...parsed };
    } catch (_) {
      // No file yet — use defaults
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.error("[veil] failed to save settings:", err);
    }
  }

  get(key) {
    return this.data[key];
  }

  getAll() {
    return { ...this.data };
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  reset() {
    this.data = { ...DEFAULTS };
    this.save();
  }
}

module.exports = { Settings, DEFAULTS };
