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
    albumUri: item.album?.uri ?? item.show?.uri,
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

/** @typedef {{ ip: string, uuid: string, name: string }} SonosRoom A room's group coordinator. */

/**
 * Room name (lowercase) → its group coordinator, from a ZoneGroupTopology GetZoneGroupState answer.
 * shortcut: keyed by the coordinator's room name, which is what Spotify shows for one room; a grouped
 * room Spotify names differently ("Office + 1") won't match. Match on members too if that shows up.
 * @param {string} soap @returns {Map<string, SonosRoom>}
 */
export function sonosRooms(soap) {
  // The state is XML escaped inside the SOAP answer; attribute values are escaped once more.
  const xml = unescapeXml(soap);
  const rooms = new Map();
  for (const [, uuid, members] of xml.matchAll(/<ZoneGroup\b[^>]*\bCoordinator="([^"]+)"[^>]*>([\s\S]*?)<\/ZoneGroup>/g)) {
    const member = [...members.matchAll(/<ZoneGroupMember\b[^>]*>/g)].map(m => m[0]).find(m => m.includes(`UUID="${uuid}"`));
    const ip = member && /\bLocation="http:\/\/([^:/"]+)/.exec(member)?.[1];
    const name = member && /\bZoneName="([^"]*)"/.exec(member)?.[1];
    if (ip && name) { rooms.set(unescapeXml(name).toLowerCase(), { ip, uuid, name: unescapeXml(name) }); }
  }
  return rooms;
}

/** One element's text, unescaped once; "" when missing. @param {string} xml @param {string} name */
const tag = (xml, name) => unescapeXml(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`).exec(xml)?.[1] ?? "");

/** Seconds from UPnP's H:MM:SS; 0 for NOT_IMPLEMENTED or "". @param {string} time */
const fromHms = time => /^\d+:\d\d:\d\d$/.test(time) ? time.split(":").reduce((n, part) => n * 60 + Number(part), 0) : 0;

/** The spotify: URI in a Sonos track URI (x-sonos-spotify:spotify%3atrack%3a…?sid=12…), else null. @param {string} uri */
export const spotifyUriOf = uri => {
  const m = /^x-sonos-spotify:(spotify%3a[a-z]+%3a[A-Za-z0-9]+)/i.exec(uri);
  return m ? decodeURIComponent(m[1]) : null;
};

/** @type {Record<string, [boolean, "off" | "context" | "track"]>} Sonos PlayMode ↔ shuffle and repeat. */
const PLAY_MODES = {
  NORMAL: [false, "off"], REPEAT_ALL: [false, "context"], REPEAT_ONE: [false, "track"],
  SHUFFLE_NOREPEAT: [true, "off"], SHUFFLE: [true, "context"], SHUFFLE_REPEAT_ONE: [true, "track"],
};
/** @param {boolean} shuffle @param {"off" | "context" | "track"} repeat */
export const playMode = (shuffle, repeat) =>
  Object.keys(PLAY_MODES).find(k => PLAY_MODES[k][0] === shuffle && PLAY_MODES[k][1] === repeat) ?? "NORMAL";

/** The DIDL in a GetPositionInfo answer's TrackMetaData or a Browse answer's Result, unescaped. @param {string} soap @param {string} field */
const didl = (soap, field) => unescapeXml(tag(soap, field));

/** A DIDL item as a queue row: its Spotify URI (else its res), title and artist. @param {string} item */
function sonosItem(item) {
  const res = tag(item, "res");
  return { uri: spotifyUriOf(res) ?? res, title: tag(item, "dc:title"), artist: tag(item, "dc:creator") };
}

/**
 * The panel's Player from a room's answers: GetTransportInfo, GetPositionInfo, GetTransportSettings,
 * GetGroupVolume and GetMediaInfo. `context`: what the sidebar last started there, shown while the
 * room still plays its queue.
 * @param {{ transport: string, position: string, settings: string, volume: string, media: string }} a
 * @param {SonosRoom} room @param {string | undefined} context @returns {Player}
 */
export function sonosPlayer(a, room, context) {
  const meta = didl(a.position, "TrackMetaData");
  const item = sonosItem(meta);
  // The speaker serves art for queue tracks at a path of its own; Connect sessions give a full URL.
  const path = tag(meta, "upnp:albumArtURI");
  const art = path.startsWith("/") ? `http://${room.ip}:1400${path}` : path;
  const [shuffle, repeat] = PLAY_MODES[tag(a.settings, "PlayMode")] ?? [false, "off"];
  const state = tag(a.transport, "CurrentTransportState");
  return {
    running: true,
    playing: state === "PLAYING" || state === "TRANSITIONING",
    volume: Number(tag(a.volume, "CurrentVolume")) || 0,
    device: { id: `sonos:${room.name}`, name: room.name, type: "Speaker", supportsVolume: true, restricted: false, sonos: true },
    shuffle,
    repeat,
    context: tag(a.media, "CurrentURI").startsWith("x-rincon-queue:") ? context : undefined,
    track: item.title ? {
      id: spotifyUriOf(tag(a.position, "TrackURI")) ?? item.uri,
      title: item.title,
      artist: item.artist,
      album: tag(meta, "upnp:album") || undefined,
      art: art || undefined,
      duration: fromHms(tag(a.position, "TrackDuration")),
      position: fromHms(tag(a.position, "RelTime")),
    } : null,
  };
}

/** The queue rows in a ContentDirectory Browse answer. @param {string} soap */
export const sonosQueue = soap => [...didl(soap, "Result").matchAll(/<item\b[\s\S]*?<\/item>/g)].map(m => sonosItem(m[0]));

/** @type {Record<string, [string, string]>} Spotify URI kind → Sonos item id prefix and class. */
const SONOS_KINDS = {
  track: ["10032020", "object.item.audioItem.musicTrack"],
  album: ["1004206c", "object.container.album.musicAlbum"],
  playlist: ["1006206c", "object.container.playlistContainer"],
};

/**
 * What AddURIToQueue takes to queue a Spotify track, album or playlist through the household's Spotify
 * account `sn` (Sonos numbers each linked account). 3079 is Spotify's service type: sid 12 × 256 + 7.
 * Null for other URIs (episodes, Liked Songs). Both strings are unescaped.
 * @param {string} uri @param {number} sn @returns {{ uri: string, meta: string } | null}
 */
export function sonosEnqueue(uri, sn) {
  const m = /^spotify:(track|album|playlist):([A-Za-z0-9]+)$/.exec(uri);
  if (!m) { return null; }
  const [prefix, cls] = SONOS_KINDS[m[1]];
  const encoded = `spotify%3a${m[1]}%3a${m[2]}`;
  const id = prefix + encoded;
  // ast-grep-ignore: hardcoded-url-js -- XML namespace names, not endpoints.
  const meta = `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">`
    + `<item id="${id}" restricted="true"><dc:title></dc:title><upnp:class>${cls}</upnp:class>`
    + `<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON3079_X_#Svc3079-0-Token</desc></item></DIDL-Lite>`;
  const target = m[1] === "track" ? `x-sonos-spotify:${encoded}?sid=12&flags=8224&sn=${sn}` : `x-rincon-cpcontainer:${id}?sid=12&flags=8300&sn=${sn}`;
  return { uri: target, meta };
}

/** Escapes text for an XML element or attribute. @param {string} s */
export const escapeXml = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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
