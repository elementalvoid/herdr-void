// The heart in the Search and Details dialogs: shows whether a song (Liked Songs) or album (your
// library) is saved, and saves or removes it on click.
import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";
import { api } from "./web.js";
import { isHot, trackHot } from "./display.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ liked: Set<string>, error: string }} Liker A dialog's state: what's saved, and its error line. */

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

/** URIs with a save or removal in flight: a second click waits, so the two can't land out of order. */
const sending = new Set();

/** Saves or removes `uri`, showing the change at once and undoing it if Spotify refuses. @param {Liker} s @param {string} uri @param {Context} cx */
function toggle(s, uri, cx) {
  if (sending.has(uri)) { return; }
  const was = s.liked.has(uri);
  if (was) { s.liked.delete(uri); } else { s.liked.add(uri); }
  s.error = "";
  sending.add(uri);
  cx.notify();
  cx.spawn(async cx => {
    try {
      await api(cx, was ? "DELETE" : "PUT", "/me/library", { query: { uris: uri } });
      // The sidebar's own heart, if this is the playing song.
      run("spotify-sidebar.liked-changed");
    } catch (e) {
      if (was) { s.liked.add(uri); } else { s.liked.delete(uri); }
      s.error = message(e);
    }
    sending.delete(uri);
    cx.notify();
  });
}

/**
 * Marks which of `uris` are in the library, 40 URIs a request (the API's limit). Best-effort: no hearts if it fails.
 * @param {Liker} s @param {string[]} uris @param {Context} cx
 */
export async function loadLikes(s, uris, cx) {
  const unique = [...new Set(uris.filter(Boolean))];
  const chunks = [];
  for (let i = 0; i < unique.length; i += 40) { chunks.push(unique.slice(i, i + 40)); }
  try {
    const answers = await Promise.all(chunks.map(c => api(cx, "GET", "/me/library/contains", { query: { uris: c.join(",") } })));
    chunks.forEach((c, i) => c.forEach((uri, j) => { if (answers[i]?.[j]) { s.liked.add(uri); } }));
  } catch { /* No hearts. */ }
}

/**
 * A 20 px heart button: filled `accent` when saved, an outline in `muted` when not.
 * @param {Liker} s @param {string} uri @param {string} key A unique id prefix. @param {Theme} t
 */
export function likeButton(s, uri, key, t) {
  const liked = s.liked.has(uri), song = uri.startsWith("spotify:track:");
  let tip = song ? "Save to Liked Songs" : "Save to your library";
  if (liked) { tip = song ? "Remove from Liked Songs" : "Remove from your library"; }
  const id = `like-${key}`;
  // The heart's hover color is set here: an svg doesn't follow the hover style's text color.
  let color = isHot(id) ? t.foreground : t.muted;
  if (liked) { color = t.accent; }
  return h_flex().id(id).size(20).flex_none().items_center().justify_center().rounded(4)
    .text_color(liked ? t.accent : t.muted).cursor_pointer().hover(h => h.bg(t.input).text_color(liked ? t.accent : t.foreground))
    .tooltip(tip).on_hover(trackHot(id)).on_click((_e, cx) => { cx.stop_propagation(); toggle(s, uri, cx); })
    .child(svg(`mods/spotify-sidebar/${liked ? "like-filled" : "like"}.svg`).size(12).text_color(color));
}
