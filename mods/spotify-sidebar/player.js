// Pure helpers for the Web API player: no herdr imports, so `node player.test.mjs` can run them.

/** @typedef {import("./spotify").Player} Player */

/**
 * The panel's Player from a GET /me/player answer (null: no active device).
 * @param {any} json @returns {Player}
 */
export function toPlayer(json) {
  if (!json) return { running: false };
  const item = json.item;
  const images = item?.album?.images ?? item?.images;
  const track = item ? {
    id: item.uri,
    title: item.name,
    // Episodes have a show, not artists.
    artist: item.artists?.map((/** @type {{ name: string }} */ a) => a.name).join(", ") || item.show?.name || "",
    album: item.album?.name ?? item.show?.name,
    art: images?.[0]?.url,
    duration: (item.duration_ms ?? 0) / 1000,
    position: (json.progress_ms ?? 0) / 1000,
  } : null;
  const d = json.device;
  return {
    running: true,
    playing: Boolean(json.is_playing),
    volume: d?.volume_percent ?? undefined,
    device: d ? { id: d.id, name: d.name, type: d.type, supportsVolume: d.supports_volume !== false, restricted: Boolean(d.is_restricted) } : undefined,
    shuffle: Boolean(json.shuffle_state),
    repeat: json.repeat_state ?? "off",
    context: json.context?.uri ?? undefined,
    track,
  };
}

/** @type {Record<string, "off" | "context" | "track">} Repeat cycles off → playlist/album → track → off. */
const REPEAT_AFTER = { off: "context", context: "track", track: "off" };
/** @param {"off" | "context" | "track" | undefined} mode */
export const nextRepeat = mode => REPEAT_AFTER[mode ?? "off"] ?? "off";

/** The playlist id in a spotify:playlist: URI, else null. @param {string | undefined} uri */
export const playlistOf = uri => /^spotify:playlist:([A-Za-z0-9]+)$/.exec(uri ?? "")?.[1] ?? null;

/**
 * The device to start playback on when none is active: the active one, this computer, else the first.
 * @param {{ id: string, type: string, is_active?: boolean, is_restricted?: boolean }[]} devices
 */
export function pickDevice(devices) {
  const usable = devices.filter(d => d.id && !d.is_restricted);
  return usable.find(d => d.is_active) ?? usable.find(d => d.type === "Computer") ?? usable[0] ?? null;
}
