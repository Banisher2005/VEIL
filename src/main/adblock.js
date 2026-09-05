const fs    = require("fs");
const path  = require("path");
const https = require("https");

// ─── Embedded fallback blocklist (~200 high-value ad/tracker domains) ────────
// Kept as a flat array; the matcher walks parent domains so subdomains
// of any listed domain are also caught (e.g. "r.bluekai.com").
const EMBEDDED_BLOCKLIST = [
  // Google ad stack
  "doubleclick.net", "googlesyndication.com", "googleadservices.com",
  "google-analytics.com", "googletagmanager.com", "googletagservices.com",
  "adservice.google.com", "googlecommerce.com", "admob.com", "2mdn.net",
  // Facebook / Meta
  "connect.facebook.net", "analytics.facebook.com",
  // Amazon ads
  "amazon-adsystem.com", "advertising.amazon.com",
  // Yahoo/Verizon
  "ads.yahoo.com", "analytics.yahoo.com", "gemini.yahoo.com",
  // DSPs & SSPs
  "advertising.com", "adsrvr.org", "adnxs.com", "appnexus.com",
  "openx.net", "pubmatic.com", "rubiconproject.com", "casalemedia.com",
  "indexexchange.com", "sovrn.com", "lijit.com", "contextweb.com",
  "pulsepoint.com", "yieldmo.com", "sharethrough.com",
  "thetradedesk.com", "ttdmp.com", "mediamath.com", "mathtag.com",
  "turn.com", "dataxu.net", "simpli.fi", "liveramp.com", "rlcdn.com",
  // Native/content ad networks
  "outbrain.com", "taboola.com", "revcontent.com", "mgid.com",
  "adblade.com", "content.ad",
  // Retargeting
  "criteo.com", "criteo.net", "adroll.com", "adform.net",
  // Data / DMP
  "exelator.com", "bluekai.com", "demdex.net", "everesttech.net",
  "omtrdc.net", "omniture.com",
  // Measurement / viewability
  "moatads.com", "scorecardresearch.com", "quantserve.com",
  "doubleverify.com", "adsafeprotected.com",
  // Analytics
  "newrelic.com", "nr-data.net", "hotjar.com", "static.hotjar.com",
  "segment.com", "segment.io", "mixpanel.com", "amplitude.com",
  "heapanalytics.com", "fullstory.com", "logrocket.com",
  "sentry.io", "bugsnag.com", "rollbar.com",
  // Social pixels
  "snap.licdn.com", "px.ads.linkedin.com", "analytics.twitter.com",
  "ads-twitter.com", "ads.pinterest.com", "ads.reddit.com",
  "ads.tiktok.com", "analytics.tiktok.com",
  // CRMs / Marketing automation
  "intercom.io", "intercomcdn.com", "drift.com", "driftt.com",
  "crisp.chat", "tawk.to", "olark.com", "zopim.com",
  "zendesk.com", "freshmarketer.com", "hubspot.com",
  "hs-analytics.net", "hs-scripts.com", "hsadspixel.net",
  "marketo.net", "pardot.com", "klaviyo.com", "mailchimp.com",
  "chimpstatic.com",
  // A/B testing
  "optimizely.com", "visualwebsiteoptimizer.com", "abtasty.com",
  "convert.com", "crazyegg.com", "luckyorange.com",
  // Tag managers (non-Google)
  "chartbeat.com", "parsely.com",
  // Video ad networks
  "freewheel.tv", "springserve.com", "tremorhub.com",
  "spotxchange.com", "spotx.tv", "teads.tv", "stickyadstv.com",
  // EU/regional ad stacks
  "smartadserver.com", "adition.com", "yieldlab.net",
  "adscale.de", "adspirit.de",
  // Misc trackers
  "statcounter.com", "clicky.com",
];

// ─── Tracking-parameter strip list ───────────────────────────────────────────
const TRACKING_PARAMS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "utm_id", "utm_source_platform", "utm_creative_format",
  "fbclid", "gclid", "gclsrc", "dclid", "msclkid", "mc_eid", "mc_cid",
  "igshid", "ref_src", "ref_url", "si", "pp",
  "pk_campaign", "pk_kwd", "pk_source", "pk_medium", "pk_content", "pk_cid",
  "yclid", "wickedid", "twclid", "li_fat_id", "ttclid",
];

// Cached Set for O(1) hostname lookups
let _blocklistSet = null;

function getBlocklistSet() {
  if (!_blocklistSet) _blocklistSet = new Set(EMBEDDED_BLOCKLIST);
  return _blocklistSet;
}

/**
 * Returns true when `hostname` matches a blocked domain or any subdomain of one.
 */
function hostnameMatchesBlocklist(hostname) {
  if (!hostname) return false;
  const set = getBlocklistSet();
  if (set.has(hostname)) return true;
  const parts = hostname.split(".");
  for (let i = 1; i < parts.length - 1; i++) {
    if (set.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

// ─── Ad URL Path / Substring Patterns ─────────────────────────────────────────
const AD_URL_PATTERNS = [
  "/pagead/",
  "/ptracking",
  "/api/stats/ads",
  "/get_midroll_info",
  "/doubleclick/",
  "/adservice/",
  "/adsystem/",
  "googleads",
  "googleadservices",
  "googlesyndication",
  "adnxs.com",
  "advertising.com",
  "criteo.com",
  "taboola.com",
  "outbrain.com",
  "scorecardresearch",
  "moatads.com",
  "pubmatic.com",
  "rubiconproject",
  "casalemedia",
  "openx.net",
  "smartadserver",
  "amazon-adsystem",
  "adroll.com",
  "popads.net",
  "propellerads.com",
  "adcolony.com",
  "unityads",
  "vungle.com",
  "chartboost.com",
  "ironsrc.com",
  "inmobi.com",
];

function shouldBlockUrl(urlStr, hostname) {
  if (hostnameMatchesBlocklist(hostname)) return true;
  if (!urlStr) return false;
  const lower = urlStr.toLowerCase();
  return AD_URL_PATTERNS.some((pat) => lower.includes(pat));
}

/**
 * Wires ad/tracker blocking into a session's webRequest pipeline.
 * Call once per Electron `session` (we use the default session for all tabs).
 *
 * @param {Electron.Session} session
 * @param {{ blocked: number }}  stats  — shared counter; main.js exposes it in state
 * @param {{ get: (key:string) => any }} [settings]
 */
function installAdBlocker(session, stats, settings) {
  session.webRequest.onBeforeRequest((details, callback) => {
    // Respect the "adBlockEnabled" runtime toggle without restarting the app
    if (settings && !settings.get("adBlockEnabled")) {
      return callback({ cancel: false });
    }

    let hostname = "";
    try {
      hostname = new URL(details.url).hostname;
    } catch (_) {
      return callback({ cancel: false });
    }

    if (shouldBlockUrl(details.url, hostname)) {
      stats.blocked += 1;
      return callback({ cancel: true });
    }

    callback({ cancel: false });
  });
}

/**
 * Strips common tracking query params from a URL string.
 * Returns the original if nothing changed (avoids needless reloads).
 */
function stripTrackingParams(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch (_) {
    return urlString;
  }

  let changed = false;
  for (const param of TRACKING_PARAMS) {
    if (url.searchParams.has(param)) {
      url.searchParams.delete(param);
      changed = true;
    }
  }

  return changed ? url.toString() : urlString;
}

/**
 * Kicks off async download of EasyList + EasyPrivacy into userData.
 * Failures are silently swallowed — we always fall back to the embedded list.
 * A future refactor can parse these files into a real trie/regex engine.
 */
async function downloadFilterLists(userDataPath) {
  const lists = [
    { name: "easylist",    url: "https://easylist.to/easylist/easylist.txt"    },
    { name: "easyprivacy", url: "https://easylist.to/easylist/easyprivacy.txt" },
  ];

  for (const list of lists) {
    const outPath = path.join(userDataPath, `${list.name}.txt`);
    try {
      await _downloadFile(list.url, outPath);
      console.log(`[veil/adblock] downloaded ${list.name} → ${outPath}`);
    } catch (err) {
      console.warn(`[veil/adblock] could not download ${list.name}:`, err.message);
    }
  }
}

function _downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      res.pipe(file);
      file.on("finish", () => { file.close(); resolve(); });
    }).on("error", reject);
  });
}

module.exports = {
  installAdBlocker,
  stripTrackingParams,
  hostnameMatchesBlocklist,
  downloadFilterLists,
};
