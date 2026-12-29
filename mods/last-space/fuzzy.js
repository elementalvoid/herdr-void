// Subsequence match, case-insensitive. Returns a score (higher is better) or -1 for no match.
// Consecutive letters and letters at a word start score more.
/** @param {string} query @param {string} text @returns {number} */
export function fuzzy(query, text) {
  const q = query.toLowerCase();
  const s = text.toLowerCase();
  let score = 0;
  let at = -1;
  for (const c of q) {
    const i = s.indexOf(c, at + 1);
    if (i < 0) return -1;
    score += 1 + (i === at + 1 ? 2 : 0) + (i === 0 || /[\s\-_/.]/.test(s[i - 1]) ? 2 : 0);
    at = i;
  }
  return score;
}
