const fs = require("fs");
const path = require("path");

class Store {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, "veil-data.json");
  }

  load() {
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      return JSON.parse(raw);
    } catch (_) {
      return null; // no file yet, or corrupt — caller falls back to defaults
    }
  }

  save(data) {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), "utf-8");
    } catch (err) {
      console.error("[veil] failed to persist state:", err);
    }
  }
}

module.exports = Store;
