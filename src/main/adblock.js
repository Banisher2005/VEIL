const BLOCKLIST = require("./blocklist");

// Query-string tracking params we strip on navigation.
const TRACKING_PARAMS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "gclsrc", "dclid", "msclkid", "mc_eid", "mc_cid",
  "igshid", "ref_src", "ref_url"
];

function hostnameMatchesBlocklist(hostname) {
  if (!hostname) return false;
  return BLOCKLIST.some(
    (domain) => hostname === domain || hostname.endsWith("." + domain)
  );
}

/**
 * Wires ad/tracker blocking into a session's webRequest pipeline.
 * Call once per Electron `session` (we use the default session for all tabs).
 */
function installAdBlocker(session, stats) {
  session.webRequest.onBeforeRequest((details, callback) => {
    let hostname = "";
    try {
      hostname = new URL(details.url).hostname;
    } catch (_) {
      return callback({ cancel: false });
    }

    if (hostnameMatchesBlocklist(hostname)) {
      stats.blocked += 1;
      return callback({ cancel: true });
    }

    callback({ cancel: false });
  });
}

/**
 * Strips common tracking query params from a URL. Returns the original
 * string unchanged if nothing needed stripping (avoids needless reloads).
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

module.exports = { installAdBlocker, stripTrackingParams, hostnameMatchesBlocklist };
