// Sonos rooms over their local UPnP API (http://<ip>:1400, no sign-in). While a room is the sidebar's
// device, everything the panel shows and does goes through here; the Web API only searches, lists
// playlists and likes. Playing a playlist, album or song replaces the room's queue with it, through the
// Spotify account linked in the Sonos app. That leaves Spotify Connect: Spotify stops seeing playback.
import { exec } from "herdr";
import { escapeXml, hms, sonosEnqueue, sonosPlayer, sonosQueue, sonosRooms } from "./player.js";

/** @typedef {import("./player.js").SonosRoom} SonosRoom */

const INSTANCE = "<InstanceID>0</InstanceID>";

/** @type {Map<string, SonosRoom> | null} Room name (lowercase) → its group coordinator. */
let rooms = null;
let lookedAt = 0;
/** The household's Spotify account number in Sonos (`sn`), once a queue add found it; 0 before. */
let account = 0;

/**
 * Sends one SOAP action and returns the answer.
 * @param {string} host @param {string} service @param {string} action @param {string} [args]
 */
async function soap(host, service, action, args = "") {
  const paths = { ZoneGroupTopology: "/ZoneGroupTopology/Control", ContentDirectory: "/MediaServer/ContentDirectory/Control" };
  const path = paths[/** @type {keyof typeof paths} */ (service)] ?? `/MediaRenderer/${service}/Control`;
  const urn = `urn:schemas-upnp-org:service:${service}:1`;
  // ast-grep-ignore: hardcoded-url-js -- SOAP namespace names, not endpoints.
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">`
    + `<s:Body><u:${action} xmlns:u="${urn}">${args}</u:${action}></s:Body></s:Envelope>`;
  const r = await exec("curl", ["-s", "--max-time", "5", "-H", 'Content-Type: text/xml; charset="utf-8"',
    "-H", `SOAPACTION: "${urn}#${action}"`, "--data-binary", body, `http://${host}:1400${path}`], { timeout: 8000 });
  if (r.code !== 0) { throw new Error(`The Sonos at ${host} did not answer.`); }
  const fault = /<errorCode>(\d+)<\/errorCode>/.exec(r.stdout)?.[1];
  if (fault) { throw new Error(`The Sonos refused ${action} (UPnP error ${fault}).`); }
  return r.stdout;
}

/** Finds the speakers over mDNS, then asks the first that answers for every room and its coordinator. */
async function discover() {
  // dns-sd browses until killed; speakers answer well within 2 s.
  const r = await exec("sh", ["-c", "dns-sd -Z _sonos._tcp local & sleep 2; kill $!"], { timeout: 6000 });
  const hosts = new Set([...r.stdout.matchAll(/\sSRV\s+\d+ \d+ \d+ (\S+?)\.?\s/g)].map(m => m[1]));
  for (const host of hosts) {
    try { return sonosRooms(await soap(host, "ZoneGroupTopology", "GetZoneGroupState")); }
    catch { /* Try the next speaker. */ }
  }
  return new Map();
}

/** Looks for the rooms again, at most once a minute. */
async function lookAgain() {
  if (Date.now() - lookedAt <= 60000) { return; }
  lookedAt = Date.now();
  rooms = await discover();
}

/** The coordinator for a room, looking again when it's missing. @param {string} name */
async function coordinator(name) {
  const key = name.toLowerCase();
  if (!rooms?.has(key)) { await lookAgain(); }
  return rooms?.get(key) ?? null;
}

/** The rooms' names, for the device picker: the last look at once, looking again when it's stale. */
export async function sonosRoomNames() {
  await lookAgain();
  return [...(rooms?.values() ?? [])].map(r => r.name).sort((a, b) => a.localeCompare(b));
}

/** Whether Spotify's name for a device is a Sonos room. @param {string} name */
export const isSonosRoom = async name => (await coordinator(name)) !== null;

/** @param {string} name */
async function room(name) {
  const found = await coordinator(name);
  if (!found) { throw new Error(`No Sonos room named ${name} answered.`); }
  return found;
}

/**
 * A room's player as the panel draws it. `context`: what the sidebar last started there.
 * @param {string} name @param {string | undefined} context
 */
export async function sonosRead(name, context) {
  const r = await room(name);
  const [transport, position, settings, volume, media] = await Promise.all([
    soap(r.ip, "AVTransport", "GetTransportInfo", INSTANCE),
    soap(r.ip, "AVTransport", "GetPositionInfo", INSTANCE),
    soap(r.ip, "AVTransport", "GetTransportSettings", INSTANCE),
    soap(r.ip, "GroupRenderingControl", "GetGroupVolume", INSTANCE),
    soap(r.ip, "AVTransport", "GetMediaInfo", INSTANCE),
  ]);
  return sonosPlayer({ transport, position, settings, volume, media }, r, context);
}

/** @param {string} ip @param {number} start 0-based @param {number} count */
const browseQueue = async (ip, start, count) => sonosQueue(await soap(ip, "ContentDirectory", "Browse",
  `<ObjectID>Q:0</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>${start}</StartingIndex>`
  + `<RequestedCount>${count}</RequestedCount><SortCriteria></SortCriteria>`));

/** The current track's number in the queue (1-based); 0 while the room plays something else. @param {string} ip */
async function trackNumber(ip) {
  const media = await soap(ip, "AVTransport", "GetMediaInfo", INSTANCE);
  if (!/<CurrentURI>x-rincon-queue:/.test(media)) { return 0; }
  return Number(/<Track>(\d+)<\/Track>/.exec(await soap(ip, "AVTransport", "GetPositionInfo", INSTANCE))?.[1]) || 0;
}

/**
 * The next `count` songs in the room's queue; empty while it plays something other than the queue.
 * Turning shuffle on reorders the queue itself (the playing song moves to the top), so the entries
 * after the current one are what plays next either way.
 * @param {string} name @param {number} count
 * @returns {Promise<{ uri: string, title: string, artist: string }[]>}
 */
export async function sonosUpNext(name, count) {
  const r = await room(name);
  const at = await trackNumber(r.ip);
  return at ? browseQueue(r.ip, at, count) : [];
}

/**
 * The room's queue after the playing entry, each with its number in the queue (1-based); empty while
 * the room plays something other than its queue.
 * @param {string} name @returns {Promise<{ uri: string, title: string, artist: string, n: number }[]>}
 */
export async function sonosQueueAfter(name) {
  const r = await room(name);
  const at = await trackNumber(r.ip);
  /** @type {{ uri: string, title: string, artist: string, n: number }[]} */
  const rows = [];
  // shortcut: reads up to 500 entries after the current one; page further if longer queues matter.
  while (at && rows.length < 500) {
    const start = at + rows.length;
    const page = await browseQueue(r.ip, start, 100);
    rows.push(...page.map((q, i) => ({ ...q, n: start + i + 1 })));
    if (page.length < 100) { break; }
  }
  return rows;
}

/**
 * Moves queue entry `from` to just before entry `before` (both 1-based, numbered as before the move).
 * @param {string} name @param {number} from @param {number} before
 */
export async function sonosMove(name, from, before) {
  const r = await room(name);
  await soap(r.ip, "AVTransport", "ReorderTracksInQueue",
    `${INSTANCE}<StartingIndex>${from}</StartingIndex><NumberOfTracks>1</NumberOfTracks><InsertBefore>${before}</InsertBefore><UpdateID>0</UpdateID>`);
}

/** Removes queue entry `n` (1-based). @param {string} name @param {number} n */
export async function sonosRemove(name, n) {
  const r = await room(name);
  await soap(r.ip, "AVTransport", "RemoveTrackFromQueue", `${INSTANCE}<ObjectID>Q:0/${n}</ObjectID><UpdateID>0</UpdateID>`);
}

/**
 * What the room plays now, for Spotify to carry on with: the current song and the queue after it (as
 * Spotify track/episode URIs) and how far into the song it is. Null while it plays something else.
 * @param {string} name @returns {Promise<{ uris: string[], position_ms?: number } | null>}
 */
export async function sonosHandoff(name) {
  const r = await room(name);
  const at = await trackNumber(r.ip);
  if (!at) { return null; }
  // shortcut: one Browse page (Sonos caps it at 100) from the current song; page on if longer queues matter.
  const [rows, now] = await Promise.all([browseQueue(r.ip, at - 1, 100), sonosRead(name, undefined)]);
  const uris = rows.map(q => q.uri).filter(u => /^spotify:(track|episode):/.test(u));
  if (!uris.length) { return null; }
  const position = uris[0] === now.track?.id ? now.track.position : 0;
  return position ? { uris, position_ms: Math.round(position * 1000) } : { uris };
}

/**
 * Adds a Spotify URI to the queue through the household's Spotify account. Sonos numbers linked
 * accounts and no UPnP call lists them, so try the one that worked last, then 1–12.
 * @param {string} ip @param {string} uri @param {number} [at] The queue position (1-based) to insert at; 0 or omitted: the end.
 */
async function enqueue(ip, uri, at = 0) {
  if (!sonosEnqueue(uri, 1)) { throw new Error("Sonos can't play this from the sidebar: only songs, albums and playlists."); }
  for (const sn of new Set([account, ...Array.from({ length: 12 }, (_, i) => i + 1)].filter(Boolean))) {
    const item = /** @type {{ uri: string, meta: string }} */ (sonosEnqueue(uri, sn));
    try {
      const added = await soap(ip, "AVTransport", "AddURIToQueue", `${INSTANCE}<EnqueuedURI>${escapeXml(item.uri)}</EnqueuedURI>`
        + `<EnqueuedURIMetaData>${escapeXml(item.meta)}</EnqueuedURIMetaData><DesiredFirstTrackNumberEnqueued>${at}</DesiredFirstTrackNumberEnqueued><EnqueueAsNext>${at ? 1 : 0}</EnqueueAsNext>`);
      if (Number(/<NumTracksAdded>(\d+)/.exec(added)?.[1]) > 0) { account = sn; return; }
    } catch { /* Another account number, or Spotify isn't linked: try the next. */ }
  }
  throw new Error("Sonos couldn't play it from Spotify. Add Spotify in the Sonos app (Settings → Services & Voice), then try again.");
}

/**
 * Adds a song or album to the room's queue: right after the playing song (`next`), else at the end.
 * Outside the queue (the room plays something else) both go to the end.
 * @param {string} name @param {string} uri @param {boolean} next
 */
export async function sonosAdd(name, uri, next) {
  const r = await room(name);
  const at = next ? await trackNumber(r.ip) : 0;
  await enqueue(r.ip, uri, at && at + 1);
}

/**
 * Replaces the room's queue with a playlist, album or song and plays it, from `track` when given.
 * @param {SonosRoom} r @param {string} uri @param {string} [track]
 */
async function playUri(r, uri, track) {
  await soap(r.ip, "AVTransport", "RemoveAllTracksFromQueue", INSTANCE);
  await enqueue(r.ip, uri);
  await soap(r.ip, "AVTransport", "SetAVTransportURI", `${INSTANCE}<CurrentURI>x-rincon-queue:${r.uuid}#0</CurrentURI><CurrentURIMetaData></CurrentURIMetaData>`);
  if (track && track !== uri) {
    // shortcut: looks at the first 500 songs for `track`; past that it plays from the top.
    for (let start = 0; start < 500; start += 100) {
      const page = await browseQueue(r.ip, start, 100);
      const at = page.findIndex(q => q.uri === track);
      if (at >= 0) { await soap(r.ip, "AVTransport", "Seek", `${INSTANCE}<Unit>TRACK_NR</Unit><Target>${start + at + 1}</Target>`); break; }
      if (page.length < 100) { break; }
    }
  }
  return soap(r.ip, "AVTransport", "Play", `${INSTANCE}<Speed>1</Speed>`);
}

/**
 * Moves `times` songs ahead: straight to that queue entry, or Next that many times outside the queue.
 * @param {string} ip @param {number} times
 */
async function skip(ip, times) {
  const at = await trackNumber(ip);
  if (at) { return soap(ip, "AVTransport", "Seek", `${INSTANCE}<Unit>TRACK_NR</Unit><Target>${at + times}</Target>`); }
  for (let i = 0; i < times; i++) { await soap(ip, "AVTransport", "Next", INSTANCE); }
}

/** @param {SonosRoom} r @param {string} command @param {string | number | boolean} [value] @param {string} [track] */
async function send(r, command, value, track) {
  const ip = r.ip;
  switch (command) {
    case "play": return soap(ip, "AVTransport", "Play", `${INSTANCE}<Speed>1</Speed>`);
    case "pause": return soap(ip, "AVTransport", "Pause", INSTANCE);
    case "next": return soap(ip, "AVTransport", "Next", INSTANCE);
    case "previous": return soap(ip, "AVTransport", "Previous", INSTANCE);
    case "seek": return soap(ip, "AVTransport", "Seek", `${INSTANCE}<Unit>REL_TIME</Unit><Target>${hms(Number(value))}</Target>`);
    case "volume": {
      // Group volume, so every speaker in a grouped room moves together (the snapshot keeps their balance).
      const level = Math.max(0, Math.min(100, Math.round(Number(value))));
      await soap(ip, "GroupRenderingControl", "SnapshotGroupVolume", INSTANCE);
      return soap(ip, "GroupRenderingControl", "SetGroupVolume", `${INSTANCE}<DesiredVolume>${level}</DesiredVolume>`);
    }
    // Shuffle and repeat together, as Sonos's PlayMode (NORMAL, SHUFFLE, REPEAT_ONE, …).
    case "playmode": return soap(ip, "AVTransport", "SetPlayMode", `${INSTANCE}<NewPlayMode>${value}</NewPlayMode>`);
    case "skip": return skip(ip, Math.max(1, Math.round(Number(value))));
    case "play-uri": return playUri(r, String(value), track);
    default: throw new Error(`Unknown Sonos command: ${command}`);
  }
}

/**
 * Sends a command to the Sonos room called `name`.
 * @param {string} name @param {string} command @param {string | number | boolean} [value] @param {string} [track]
 */
export async function sonos(name, command, value, track) {
  const r = await room(name);
  try { await send(r, command, value, track); }
  catch (e) {
    // The speaker's IP or the group's coordinator may have changed: look again once.
    lookedAt = 0;
    const again = await coordinator(name);
    if (!again || again.ip === r.ip) { throw e; }
    await send(again, command, value, track);
  }
}
