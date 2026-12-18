// node mods/spotify-sidebar/player.test.mjs
import assert from "node:assert/strict";
import { nextRepeat, pickDevice, playlistOf, toPlayer } from "./player.js";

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
console.log("player.js ok");
