// node mods/spotify-sidebar/results.test.mjs
import assert from "node:assert/strict";
import { playlistUriOf, toHome, toResults } from "./results.js";

const t = (/** @type {string} */ id) => ({ uri: `spotify:track:${id}`, name: id, artists: [{ name: "A" }], album: { uri: "spotify:album:lp", name: "LP" } });
const me = { id: "a1", name: "Artist" };

assert.deepEqual(toResults({ tracks: { items: [t("x"), null] } }),
  [{ kind: "track", uri: "spotify:track:x", name: "x", detail: "A · LP", context: "spotify:album:lp" }]);

const home = toHome({
  recent: { items: [{ track: t("r1") }, { track: t("r1") }, { track: t("r2") }] },
  top: { items: [t("r2"), t("t1")] },
  more: [
    { artist: me, found: {
      albums: { items: [
        { uri: "spotify:album:mine", name: "Mine", artists: [me], release_date: "2020-01-01" },
        { uri: "spotify:album:other", name: "Other", artists: [{ id: "a2", name: "B" }] }] },
      playlists: { items: [null, { uri: "spotify:playlist:p", name: "P", owner: { display_name: "o" } }] } } },
    { artist: { id: "a3", name: "Gone" }, found: null },
  ],
});
assert.deepEqual(home.map(r => [r.section, r.name]), [
  ["Recently played", "r1"], ["Recently played", "r2"],
  ["Your top songs", "t1"],
  ["For fans of Artist", "Mine"], ["For fans of Artist", "P"],
]);
assert.equal(home[3].detail, "Artist · 2020");
assert.deepEqual(toHome({}), []);
const dw = "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M";
assert.equal(playlistUriOf("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=0000000000000000"), dw);
assert.equal(playlistUriOf(" https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M "), dw);
assert.equal(playlistUriOf(dw), dw);
assert.equal(playlistUriOf("https://open.spotify.com/album/37i9dQZF1DXcBWIGoYBM5M"), null);
assert.equal(playlistUriOf("chill"), null);
console.log("ok");
