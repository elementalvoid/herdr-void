// Controls Sonos speakers over their local UPnP API (http://<ip>:1400, no sign-in), for the Web API's
// restricted devices. Tested on a Spotify Connect session (x-sonos-vli): play, pause, next, previous,
// seek and group volume act on it and Spotify sees the change. SetPlayMode is accepted but ignored
// there, so shuffle and repeat stay with the desktop app.
import { exec } from "herdr";
import { hms, sonosRooms } from "./player.js";

const INSTANCE = "<InstanceID>0</InstanceID>";
/** The commands a Sonos takes over UPnP. */
export const SONOS_COMMANDS = new Set(["play", "pause", "next", "previous", "seek", "volume"]);

/** @type {Map<string, string> | null} Room name (lowercase) → its group coordinator's IP. */
let rooms = null;
let lookedAt = 0;

/**
 * Sends one SOAP action and returns the answer.
 * @param {string} host @param {string} service @param {string} action @param {string} [args]
 */
async function soap(host, service, action, args = "") {
  const path = service === "ZoneGroupTopology" ? "/ZoneGroupTopology/Control" : `/MediaRenderer/${service}/Control`;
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

/** The coordinator IP for a room, looking again at most once a minute. @param {string} name */
async function coordinator(name) {
  const key = name.toLowerCase();
  if (!rooms?.has(key) && Date.now() - lookedAt > 60000) {
    lookedAt = Date.now();
    rooms = await discover();
  }
  return rooms?.get(key) ?? null;
}

/** @param {string} ip @param {string} command @param {string | number | boolean} [value] */
async function send(ip, command, value) {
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
    default: throw new Error(`Unknown Sonos command: ${command}`);
  }
}

/**
 * Sends a transport or volume command to the Sonos room Spotify calls `name`.
 * Resolves false when no Sonos room has that name.
 * @param {string} name @param {string} command @param {string | number | boolean} [value]
 */
export async function sonos(name, command, value) {
  const ip = await coordinator(name);
  if (!ip) { return false; }
  try { await send(ip, command, value); }
  catch (e) {
    // The speaker's IP or the group's coordinator may have changed: look again once.
    lookedAt = 0;
    rooms = null;
    const again = await coordinator(name);
    if (!again || again === ip) { throw e; }
    await send(again, command, value);
  }
  return true;
}
