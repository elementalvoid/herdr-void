// Queuing songs and albums from the Search and Details dialogs, and the buttons that do it.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, shared } from "herdr";
import { api } from "./web.js";
import { SONOS_KEY } from "./devices.js";
import { sonosAdd } from "./sonos.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ queued: Map<string, "busy" | "done">, error: string }} Queuer A dialog's state: what it queued, and its error line. */

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

/** The Sonos room the sidebar plays on, else null (Spotify Connect). */
const room = () => { const r = shared(SONOS_KEY); return typeof r === "string" && r ? r : null; };

/** Every track URI on an album, in order (up to 250). @param {Context} cx @param {string} uri */
async function albumTracks(cx, uri) {
  const id = uri.split(":")[2];
  /** @type {string[]} */
  const out = [];
  for (let page = 0; page < 5; page++) {
    const r = await api(cx, "GET", `/albums/${id}/tracks`, { query: { limit: "50", offset: String(out.length) } });
    out.push(...(r?.items ?? []).map((/** @type {any} */ x) => x.uri));
    if (!r?.next) { break; }
  }
  return out;
}

/**
 * Queues a song or album. A Sonos room inserts it right after the playing song (`next`) or at the end.
 * Spotify Connect has one queue ("Next in queue": after the current song and earlier adds, before the
 * album or playlist resumes) and takes one track per call, so an album goes in track by track.
 * @param {Queuer} s @param {string} uri @param {boolean} next @param {Context} cx
 */
function enqueue(s, uri, next, cx) {
  if (s.queued.get(uri) === "busy") { return; }
  s.error = "";
  s.queued.set(uri, "busy");
  cx.notify();
  cx.spawn(async cx => {
    try {
      const r = room();
      if (r) { await sonosAdd(r, uri, next); }
      else {
        const tracks = uri.startsWith("spotify:album:") ? await albumTracks(cx, uri) : [uri];
        for (const t of tracks) { await api(cx, "POST", "/me/player/queue", { query: { uri: t } }); }
      }
      s.queued.set(uri, "done");
      run("spotify-sidebar.queue-changed");
    } catch (e) {
      s.queued.delete(uri);
      s.error = message(e);
    }
    cx.notify();
  });
}

/**
 * The queue controls for a song or album: Play next and Add to queue on a Sonos room, one Add to
 * queue on Spotify Connect; "Queued" once added.
 * @param {Queuer} s @param {string} uri @param {string} key A unique id prefix. @param {Theme} t
 */
export function queueButtons(s, uri, key, t) {
  const state = s.queued.get(uri);
  const box = h_flex().gap(2).flex_none().items_center();
  if (state) { return box.child(div().px(6).text_size(11).text_color(t.accent).child(state === "busy" ? "Queuing…" : "Queued")); }
  /** @param {string} label @param {string} tip @param {boolean} next */
  const b = (label, tip, next) => h_flex().id(`${key}-${next ? "next" : "end"}`).h(20).px(6).items_center().rounded(4)
    .text_size(11).text_color(t.muted).cursor_pointer().hover(h => h.bg(t.raised).text_color(t.foreground)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation(); enqueue(s, uri, next, cx); }).child(label);
  if (!room()) { return box.child(b("+ Queue", "Add to Spotify's queue: plays after the current song and anything queued before it", true)); }
  return box.child(b("Play next", "Play right after the current song", true))
    .child(b("+ Queue", "Add to the end of the queue", false));
}
