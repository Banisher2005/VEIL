const fs   = require("fs");
const path = require("path");

class Bookmarks {
  constructor(dataDir) {
    this._file = path.join(dataDir, "veil-bookmarks.json");
    this._data = this._load();
  }

  _load() {
    try {
      return JSON.parse(fs.readFileSync(this._file, "utf-8"));
    } catch {
      return [];
    }
  }

  _save() {
    try {
      fs.writeFileSync(this._file, JSON.stringify(this._data, null, 2));
    } catch (err) {
      console.error("[veil/bookmarks] save failed:", err.message);
    }
  }

  has(url) {
    return this._data.some((b) => b.url === url);
  }

  add(url, title) {
    if (this.has(url)) return;
    this._data.push({ url, title: title || url, addedAt: Date.now() });
    this._save();
  }

  remove(url) {
    this._data = this._data.filter((b) => b.url !== url);
    this._save();
  }

  toggle(url, title) {
    if (this.has(url)) {
      this.remove(url);
      return false;
    } else {
      this.add(url, title);
      return true;
    }
  }

  getAll() {
    return [...this._data].reverse(); // newest first
  }
}

module.exports = { Bookmarks };
