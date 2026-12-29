// `$HOME` becomes `~`, then the leftmost non-final segments drop to 3, 2, then 1
// chars until the path fits `max` chars; the rightmost stay whole. Last resort: `…/<basename>`.
// `home` is null for a remote machine (its home is unknown here).
/** @param {string} cwd @param {string | null} home @param {number} max @returns {string} */
export function shortenCwd(cwd, home, max) {
  const inHome = Boolean(home) && (cwd === home || cwd.startsWith(home + "/"));
  if (inHome && cwd === home) return "~";
  const prefix = inHome ? "~/" : cwd.startsWith("/") ? "/" : "";
  const segs = (inHome ? cwd.slice(home.length) : cwd).split("/").filter(Boolean);
  const build = (/** @type {string[]} */ parts) => prefix + parts.join("/");
  const whole = build(segs);
  if (whole.length <= max) return whole;
  for (const len of [3, 2, 1]) {
    for (let count = 1; count < segs.length; count++) {
      const plain = build(segs.map((s, i) => (i < count ? s.slice(0, len) : s)));
      if (plain.length <= max) return plain;
    }
  }
  return build(segs.length > 1 ? ["\u2026", segs.at(-1)] : segs);
}
