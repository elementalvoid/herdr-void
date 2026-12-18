// Accept Spotify's Share link (including localized links) or a playlist URI.
// Keeping only the ID discards share/tracking parameters.
/** @param {unknown} link @returns {string | null} */
export function playlistId(link) {
  const value = String(link ?? "").trim();
  const uri = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(value);
  const web = /^https:\/\/open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?playlist\/([A-Za-z0-9]{22})\/?(?:[?#][^\s]*)?$/.exec(value);
  return (uri ?? web)?.[1] ?? null;
}

/** @param {string | null} text @returns {import("./spotify").Pin[]} */
export function readPins(text) {
  if (text === null) return [];
  /** @type {unknown} */
  let list;
  try { list = JSON.parse(text); }
  catch { throw new Error("The pinned playlists file is not valid JSON."); }
  if (!Array.isArray(list) || list.some((/** @type {Partial<import("./spotify").Pin> | null} */ p) => !p || typeof p.name !== "string" || !p.name.trim() ||
      typeof p.id !== "string" || !/^[A-Za-z0-9]{22}$/.test(p.id))) {
    throw new Error("The pinned playlists file contains an invalid entry.");
  }
  return list;
}

/** @param {import("./spotify").Pin[]} pins @param {unknown} name @param {unknown} link @returns {import("./spotify").Pin[]} */
export function pinPlaylist(pins, name, link) {
  const id = playlistId(link);
  if (!id) throw new Error("Paste a Spotify playlist link or spotify:playlist: URI.");
  const label = String(name ?? "").trim();
  if (!label) throw new Error("Give the playlist a name.");
  if (pins.some(p => p.id === id)) return pins.map(p => p.id === id ? { id, name: label } : p);
  return [...pins, { id, name: label }];
}
