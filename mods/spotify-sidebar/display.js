/** FNV-1a, 32 bits, as 8 hex digits. @param {string} s @param {number} seed */
const fnv = (s, seed) => {
  let h = seed;
  for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; }
  return h.toString(16).padStart(8, "0");
};

/**
 * Where a cover is saved: Spotify's art by its hash, a Sonos speaker's art (/getaa on port 1400) by a
 * hash of its URL. Null for anything else.
 * @param {string | undefined} url @returns {string | null}
 */
export function coverAsset(url) {
  const match = /^https:\/\/i\.scdn\.co\/image\/([a-fA-F0-9]{40})$/.exec(url || "");
  if (match) { return `data/spotify-sidebar/art/${match[1].toLowerCase()}.jpg`; }
  if (/^http:\/\/[\d.]+:1400\/getaa\?/.test(url || "")) { return `data/spotify-sidebar/art/sonos-${fnv(String(url), 2166136261)}${fnv(String(url), 16777619)}.jpg`; }
  return null;
}

/** @param {number | undefined} textWidth @param {number | undefined} clipWidth @param {number} zoom */
export function scrollDistance(textWidth, clipWidth, zoom) {
  if (!textWidth || !clipWidth) { return 0; }
  return Math.max(0, (textWidth - clipWidth) / (zoom || 1));
}
