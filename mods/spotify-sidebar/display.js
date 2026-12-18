/** @param {string | undefined} url @returns {string | null} */
export function coverAsset(url) {
  const match = /^https:\/\/i\.scdn\.co\/image\/([a-fA-F0-9]{40})$/.exec(url || "");
  return match ? "data/spotify-sidebar/art/" + match[1].toLowerCase() + ".jpg" : null;
}

/** @param {number | undefined} textWidth @param {number | undefined} clipWidth @param {number} zoom */
export function scrollDistance(textWidth, clipWidth, zoom) {
  if (!textWidth || !clipWidth) return 0;
  return Math.max(0, (textWidth - clipWidth) / (zoom || 1));
}
