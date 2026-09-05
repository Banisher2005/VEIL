const fs = require("fs");
const path = require("path");

/**
 * Lightweight history tracker backed by a JSON file.
 * Deduplicates by URL, bumps visit count, keeps sorted by recency.
 * Powers omnibox autocomplete — no SQLite dep required for the MVP.
 */
class History {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, "veil-history.json");
    this.entries = [];
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      this.entries = JSON.parse(raw);
    } catch (_) {
      this.entries = [];
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      // Keep last 5000 entries to bound file size
      const trimmed = this.entries.slice(0, 5000);
      fs.writeFileSync(this.filePath, JSON.stringify(trimmed, null, 2));
    } catch (err) {
      console.error("[veil] failed to save history:", err);
    }
  }

  add(url, title = "") {
    if (!url || url.startsWith("file://") || url === "about:blank") return;

    const existing = this.entries.find((e) => e.url === url);
    if (existing) {
      existing.visitCount += 1;
      existing.lastVisitedAt = Date.now();
      existing.title = title || existing.title;
    } else {
      this.entries.unshift({
        url,
        title: title || url,
        visitCount: 1,
        lastVisitedAt: Date.now(),
      });
    }
    // Re-sort by recency
    this.entries.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
    this.save();
  }

  /**
   * Returns up to `limit` entries matching `query` in url or title.
   * An empty query returns the most recent entries.
   */
  search(query, limit = 8) {
    const q = (query || "").toLowerCase().trim();
    if (!q) return this.entries.slice(0, limit);

    return this.entries
      .filter((e) => {
        const inUrl   = e.url.toLowerCase().includes(q);
        const inTitle = (e.title || "").toLowerCase().includes(q);
        return inUrl || inTitle;
      })
      .slice(0, limit);
  }

  getRecent(limit = 10) {
    return this.entries.slice(0, limit);
  }

  getAll() {
    return this.entries;
  }

  remove(url) {
    this.entries = this.entries.filter((e) => e.url !== url);
    this.save();
  }

  clear() {
    this.entries = [];
    this.save();
  }
}

module.exports = { History };
