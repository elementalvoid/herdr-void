// Search dialog rows from Web API answers (search results, and the suggestions shown before typing),
// and playlist links for the Playlists dialog's pins. Pure, so results.test.mjs tests it with node.

/** @typedef {{ kind: "track" | "album" | "playlist", uri: string, name: string, detail: string, context?: string, section?: string }} Result */

/** @param {any[] | undefined} artists */
const names = artists => (artists ?? []).map(a => a.name).join(", ");

/** @param {any} t @returns {Result} */
const track = t => ({ kind: "track", uri: t.uri, name: t.name,
  detail: [names(t.artists), t.album?.name].filter(Boolean).join(" · "), context: t.album?.uri });
/** @param {any} a @returns {Result} */
const album = a => ({ kind: "album", uri: a.uri, name: a.name,
  detail: [names(a.artists), a.release_date?.slice(0, 4)].filter(Boolean).join(" · ") });
/** @param {any} p @returns {Result} */
const playlist = p => ({ kind: "playlist", uri: p.uri, name: p.name, detail: p.owner?.display_name || "" });

/** The results of one GET /search, songs first. @param {any} r @returns {Result[]} */
export function toResults(r) {
  return [
    ...(r?.tracks?.items ?? []).filter(Boolean).map(track),
    ...(r?.albums?.items ?? []).filter(Boolean).map(album),
    ...(r?.playlists?.items ?? []).filter(Boolean).map(playlist),
  ];
}

/**
 * Suggestions: recently played, top tracks, then per top artist their albums and playlists found by
 * searching their name. Each item shows once, in its first section.
 * @param {{ recent?: any, top?: any, more?: { artist: any, found: any }[] }} answers
 * GET /me/player/recently-played, GET /me/top/tracks, and GET /search per artist (null when it failed)
 * @returns {Result[]}
 */
export function toHome({ recent, top, more = [] }) {
  const seen = new Set();
  /** @type {Result[]} */
  const out = [];
  /** @param {Result[]} rows @param {number} n @param {string} section */
  const take = (rows, n, section) => {
    for (const r of rows) {
      if (!n) { return; }
      if (!r.uri || seen.has(r.uri)) { continue; }
      seen.add(r.uri);
      out.push({ ...r, section });
      n--;
    }
  };
  take((recent?.items ?? []).map((/** @type {any} */ i) => i?.track).filter(Boolean).map(track), 5, "Recently played");
  take((top?.items ?? []).filter(Boolean).map(track), 5, "Your top songs");
  for (const { artist, found } of more) {
    const section = `For fans of ${artist.name}`;
    // A name search also finds other artists' albums; keep the artist's own.
    take((found?.albums?.items ?? []).filter((/** @type {any} */ a) => a?.artists?.some((/** @type {any} */ x) => x.id === artist.id))
      .map(album), 3, section);
    take((found?.playlists?.items ?? []).filter(Boolean).map(playlist), 2, section);
  }
  return out;
}

/**
 * The playlist URI in a pasted link (open.spotify.com/playlist/…, with or without intl-xx/ and ?si=)
 * or URI (spotify:playlist:…), or null.
 * @param {string} text
 */
export function playlistUriOf(text) {
  const m = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/|spotify:playlist:)([A-Za-z0-9]{22})\b/.exec(text);
  return m ? `spotify:playlist:${m[1]}` : null;
}
