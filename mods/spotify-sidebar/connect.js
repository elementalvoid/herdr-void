// Spotify Connect devices on the LAN (Sonos rooms, Echos, TVs) that may not be on the account yet.
// The Spotify apps find these over mDNS and log them in when picked (ZeroConf addUser). The Web API
// can't do that login: the token exchange it needs refuses third-party apps ("client_id: not
// allowed", tested). So the picker lists them and sends you to the Spotify app to pick one.
import { exec } from "herdr";
import { connectDevice, connectServices } from "./player.js";

/** @typedef {import("./player.js").LanDevice} LanDevice */

/** @type {LanDevice[] | null} The last scan, shared by every copy so the picker opens with it. */
let last = null;

/** The last scan's devices, or null before the first one finishes. */
export const lanDevices = () => last;

/** Finds the devices (one 2 s mDNS browse, then every getInfo at once) and keeps the result. */
export async function scanLan() {
  // dns-sd browses until killed; devices answer well within 2 s.
  const r = await exec("sh", ["-c", "dns-sd -Z _spotify-connect._tcp local & sleep 2; kill $!"], { timeout: 6000 });
  const found = await Promise.all(connectServices(r.stdout).map(getInfo));
  /** @type {LanDevice[]} */
  const devices = [];
  for (const d of found) {
    if (d && !devices.some(seen => seen.id === d.id)) { devices.push(d); }
  }
  last = devices.sort((a, b) => a.name.localeCompare(b.name));
  return last;
}

/** @param {import("./player.js").ConnectService} s @returns {Promise<LanDevice | null>} */
async function getInfo(s) {
  try {
    // -4: some devices (an ecobee) don't answer over IPv6, and .local names resolve to both.
    const r = await exec("curl", ["-4", "-s", "--max-time", "4", `http://${s.host}:${s.port}${s.path}?action=getInfo`], { timeout: 6000 });
    return r.code === 0 ? connectDevice(JSON.parse(r.stdout)) : null;
  } catch { return null; }
}
