// Pure helpers for the Web API player and Sonos: no herdr imports, so `node player.test.mjs` can run them.

/** @typedef {import("./spotify").Player} Player */

/**
 * The panel's Player from a GET /me/player answer (null: no active device).
 * @param {any} json @returns {Player}
 */
export function toPlayer(json) {
  if (!json) { return { running: false }; }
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

/** @param {string} s */
const unescapeXml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * Room name (lowercase) → its group coordinator's IP, from a ZoneGroupTopology GetZoneGroupState answer.
 * shortcut: keyed by the coordinator's room name, which is what Spotify shows for one room; a grouped
 * room Spotify names differently ("Office + 1") won't match. Match on members too if that shows up.
 * @param {string} soap @returns {Map<string, string>}
 */
export function sonosRooms(soap) {
  // The state is XML escaped inside the SOAP answer; attribute values are escaped once more.
  const xml = unescapeXml(soap);
  const rooms = new Map();
  for (const [, uuid, members] of xml.matchAll(/<ZoneGroup\b[^>]*\bCoordinator="([^"]+)"[^>]*>([\s\S]*?)<\/ZoneGroup>/g)) {
    const member = [...members.matchAll(/<ZoneGroupMember\b[^>]*>/g)].map(m => m[0]).find(m => m.includes(`UUID="${uuid}"`));
    const ip = member && /\bLocation="http:\/\/([^:/"]+)/.exec(member)?.[1];
    const name = member && /\bZoneName="([^"]*)"/.exec(member)?.[1];
    if (ip && name) { rooms.set(unescapeXml(name).toLowerCase(), ip); }
  }
  return rooms;
}

/** Seconds as UPnP's H:MM:SS. @param {number} seconds */
export function hms(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** @typedef {{ host: string, port: number, path: string }} ConnectService Where a device answers ZeroConf getInfo. */
/** @typedef {{ id: string, name: string, type: string, model: string }} LanDevice */

/**
 * The Spotify Connect ZeroConf services in `dns-sd -Z _spotify-connect._tcp` output: each SRV line
 * gives a host and port, its TXT line the path (CPath).
 * @param {string} out @returns {ConnectService[]}
 */
export function connectServices(out) {
  /** @type {Map<string, { host?: string, port?: number, path?: string }>} */
  const byInstance = new Map();
  /** @param {string} instance */
  const entry = instance => {
    const found = byInstance.get(instance) ?? {};
    byInstance.set(instance, found);
    return found;
  };
  for (const line of out.split("\n")) {
    const srv = /^(\S+)\s+SRV\s+\d+ \d+ (\d+) (\S+?)\.?(?:\s|$)/.exec(line);
    if (srv) { Object.assign(entry(srv[1]), { port: Number(srv[2]), host: srv[3] }); continue; }
    const txt = /^(\S+)\s+TXT\s.*"CPath=([^"]*)"/.exec(line);
    if (txt) { entry(txt[1]).path = txt[2]; }
  }
  /** @type {ConnectService[]} */
  const services = [];
  for (const { host, port, path } of byInstance.values()) {
    if (host && port) { services.push({ host, port, path: path || "/" }); }
  }
  return services;
}

/** ZeroConf deviceType → the Web API's device type names, which pick the icon. */
/** @type {Record<string, string>} */
const CONNECT_TYPES = {
  COMPUTER: "Computer", SMARTPHONE: "Smartphone", TABLET: "Tablet", TV: "TV", CAST_VIDEO: "TV",
  AVR: "AVR", STB: "STB", GAME_CONSOLE: "GameConsole", AUTOMOBILE: "Automobile",
};

/** @param {unknown} s */
const text = s => typeof s === "string" ? s.trim() : "";

/**
 * A ZeroConf getInfo answer as a picker row; null without a usable name. The name is the one the
 * Spotify apps show: remoteName, else the first alias (Echo, ecobee), else brand and model.
 * @param {any} info @returns {LanDevice | null}
 */
export function connectDevice(info) {
  if (!info || typeof info !== "object") { return null; }
  const model = [text(info.brandDisplayName), text(info.modelDisplayName).replace(/_/g, " ")].filter(Boolean).join(" ");
  const name = text(info.remoteName) || text(info.aliases?.[0]?.name) || model;
  if (!name) { return null; }
  return { id: text(info.deviceID) || name, name, type: CONNECT_TYPES[info.deviceType] ?? "Speaker", model };
}
