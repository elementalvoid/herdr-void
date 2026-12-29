import { appHome, exec } from "herdr";
import * as fs from "fs/promises";

// Album art: the API gives an i.scdn.co URL, but fetch() here reads text only, so curl saves the image.
/** Saves the cover at `path` (an asset path from coverAsset) unless it's there already. @param {string} url @param {string} path */
export async function downloadCover(url, path) {
  const file = `${appHome()}/${path}`;
  if (await fs.exists(file)) { return; }
  await fs.mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  const r = await exec("curl", ["-fsSL", "--max-time", "15", "-o", file, url], { timeout: 20000 });
  if (r.code !== 0 || !await fs.exists(file)) { throw new Error("Artwork unavailable."); }
}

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

// An svg takes its color when built, so a parent's hover text color never reaches it. Icon buttons
// track which one is under the pointer (one pointer: one id for every copy) and color the glyph themselves.
/** @type {string | null} */
let hot = null;
/** Whether the element `id` is under the pointer. @param {string} id */
export const isHot = id => hot === id;
/**
 * An on_hover handler marking `id` as under the pointer, then calling `then`, then redrawing.
 * @param {string} id @param {(hovered: boolean, cx: import("gpui-kit").Context) => void} [then]
 */
export const trackHot = (id, then) => (/** @type {boolean} */ hovered, /** @type {import("gpui-kit").Context} */ cx) => {
  if (hovered) { hot = id; } else if (hot === id) { hot = null; }
  then?.(hovered, cx);
  cx.notify();
};
