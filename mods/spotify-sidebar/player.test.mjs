// node mods/spotify-sidebar/player.test.mjs
import assert from "node:assert/strict";
import { connectDevice, connectServices, hms, nextRepeat, pickDevice, playlistOf, sonosRooms, toPlayer } from "./player.js";

assert.deepEqual(toPlayer(null), { running: false });

const p = toPlayer({
  is_playing: true, progress_ms: 12500, shuffle_state: true, repeat_state: "context",
  device: { id: "d1", name: "Mac", type: "Computer", volume_percent: 40, supports_volume: true },
  context: { uri: "spotify:playlist:abc" },
  item: { uri: "spotify:track:t1", name: "Song", duration_ms: 180000,
    artists: [{ name: "A" }, { name: "B" }], album: { name: "LP", images: [{ url: "big" }, { url: "small" }] } },
});
assert.equal(p.playing, true);
assert.equal(p.volume, 40);
assert.equal(p.shuffle, true);
assert.equal(p.repeat, "context");
assert.equal(p.context, "spotify:playlist:abc");
assert.deepEqual(p.track, { id: "spotify:track:t1", title: "Song", artist: "A, B", album: "LP", art: "big", duration: 180, position: 12.5 });

const ep = toPlayer({ is_playing: false, device: null,
  item: { uri: "spotify:episode:e1", name: "Ep", duration_ms: 1000, show: { name: "Pod" }, images: [{ url: "cover" }] } });
assert.equal(ep.track.artist, "Pod");
assert.equal(ep.track.art, "cover");
assert.equal(ep.device, undefined);
assert.equal(p.device.restricted, false);
assert.equal(toPlayer({ device: { id: null, name: "Office", type: "Speaker", is_restricted: true } }).device.restricted, true);
assert.equal(toPlayer({ item: null }).track, null);

assert.equal(nextRepeat("off"), "context");
assert.equal(nextRepeat("context"), "track");
assert.equal(nextRepeat("track"), "off");

assert.equal(playlistOf("spotify:playlist:37i9dQZF1"), "37i9dQZF1");
assert.equal(playlistOf("spotify:album:x"), null);

assert.equal(pickDevice([]), null);
assert.equal(pickDevice([{ id: "p", type: "Smartphone" }, { id: "c", type: "Computer" }]).id, "c");
assert.equal(pickDevice([{ id: "c", type: "Computer" }, { id: "s", type: "Speaker", is_active: true }]).id, "s");
assert.equal(pickDevice([{ id: "r", type: "Computer", is_restricted: true }, { id: "p", type: "Smartphone" }]).id, "p");
// GetZoneGroupState: the state is escaped inside the SOAP answer, names once more. A grouped room's
// coordinator isn't its first member, and hidden members (Sub) aren't rooms of their own.
const esc = (/** @type {string} */ s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// ast-grep-ignore: hardcoded-url-js -- fixture speaker addresses.
const state = `<ZoneGroupState><ZoneGroups>`
  + `<ZoneGroup Coordinator="RINCON_A" ID="RINCON_A:1"><ZoneGroupMember UUID="RINCON_A" Location="http://10.0.0.1:1400/xml/device_description.xml" ZoneName="Office"/></ZoneGroup>`
  + `<ZoneGroup ID="RINCON_C:2" Coordinator="RINCON_C"><ZoneGroupMember UUID="RINCON_B" Location="http://10.0.0.2:1400/x.xml" ZoneName="Kid&apos;s Room"><Satellite UUID="RINCON_S" Location="http://10.0.0.9:1400/x.xml" ZoneName="Sub" Invisible="1"/></ZoneGroupMember>`
  + `<ZoneGroupMember UUID="RINCON_C" Location="http://10.0.0.3:1400/x.xml" ZoneName="Kid&apos;s Room"/></ZoneGroup>`
  + `</ZoneGroups></ZoneGroupState>`;
const soap = `<s:Envelope><s:Body><u:GetZoneGroupStateResponse><ZoneGroupState>${esc(state)}</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`;
assert.deepEqual([...sonosRooms(soap)], [["office", "10.0.0.1"], ["kid's room", "10.0.0.3"]]);
assert.equal(sonosRooms("<error/>").size, 0);

assert.equal(hms(0), "0:00:00");
assert.equal(hms(30.9), "0:00:30");
assert.equal(hms(3725), "1:02:05");
assert.equal(hms(-4), "0:00:00");

// dns-sd -Z: SRV and TXT lines per instance; escaped names (\032) stay one token; no TXT means path "/".
const zone = [
  "lb._dns-sd._udp                                 PTR     @",
  "_spotify-connect._tcp                           PTR     sonosRINCON_A._spotify-connect._tcp",
  "sonosRINCON_A._spotify-connect._tcp SRV     0 0 1400 Sonos-A.local. ; Replace with unicast FQDN of target host",
  "sonosRINCON_A._spotify-connect._tcp TXT     \"CPath=/spotifyzc\" \"VERSION=1\"",
  "SpotifyConnect\\032#2._spotify-connect._tcp      SRV     0 0 4070 none-2.local. ; Replace with unicast FQDN of target host",
  "SpotifyConnect\\032#2._spotify-connect._tcp      TXT     \"CPath=/spotifyConnect\"",
  "bare._spotify-connect._tcp SRV 0 0 8200 bare.local.",
].join("\n");
assert.deepEqual(connectServices(zone), [
  { host: "Sonos-A.local", port: 1400, path: "/spotifyzc" },
  { host: "none-2.local", port: 4070, path: "/spotifyConnect" },
  { host: "bare.local", port: 8200, path: "/" },
]);
assert.deepEqual(connectServices("Browsing for _spotify-connect._tcp.local"), []);

assert.deepEqual(connectDevice({ deviceID: "d1", remoteName: "Office", deviceType: "SPEAKER", brandDisplayName: "Sonos", modelDisplayName: "Five" }),
  { id: "d1", name: "Office", type: "Speaker", model: "Sonos Five" });
assert.deepEqual(connectDevice({ deviceID: "d2", remoteName: "", aliases: [{ name: "My-ecobee" }], deviceType: "SPEAKER", brandDisplayName: "ecobee", modelDisplayName: "Smart_Thermostat_Premium" }),
  { id: "d2", name: "My-ecobee", type: "Speaker", model: "ecobee Smart Thermostat Premium" });
assert.equal(connectDevice({ deviceID: "d3", deviceType: "TV", brandDisplayName: "samsung", modelDisplayName: "qn65" }).name, "samsung qn65");
assert.equal(connectDevice({ deviceType: "TV", remoteName: "65\" OLED" }).type, "TV");
assert.equal(connectDevice({ deviceID: "x" }), null);
assert.equal(connectDevice(null), null);

process.stdout.write("player.js ok\n");
