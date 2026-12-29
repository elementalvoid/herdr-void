// The Up next dialog: the same mod opened with props { view: "upnext" }, from the sidebar's "Up next"
// label. Lists the whole queue after the playing song. On a Sonos room each row can move up or down,
// play next or be removed (UPnP edits the room's queue). Spotify's Web API can't reorder or remove
// queue items, so on Spotify Connect the list only skips and likes.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, run, setShared, shared } from "herdr";
import { api } from "./web.js";
import { SONOS_KEY } from "./devices.js";
import { sonosMove, sonosQueueAfter, sonosRemove } from "./sonos.js";
import { likeButton, loadLikes } from "./like.js";
import { tracking } from "./details.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ uri: string, title: string, artist: string, n?: number }} Row `n`: its number in a Sonos queue. */

/** shared() key: how many songs the dialog asks the panel to skip, `{ times, at }`. */
export const SKIP_KEY = "spotify-sidebar.skip";

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

/** The Sonos room the sidebar plays on, else null (Spotify Connect). */
const currentRoom = () => { const r = shared(SONOS_KEY); return typeof r === "string" && r ? r : null; };

export function openUpNext() {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "upnext" }, width: 480, height: 560 });
}

/** @param {Context} cx */
export function upNextState(cx) {
  const s = {
    /** @type {Row[] | null} null while loading. */
    rows: null,
    /** @type {string | null} The Sonos room the queue was read from. */
    room: currentRoom(),
    /** @type {Set<string>} */
    liked: new Set(),
    /** @type {string | null} */
    hover: null,
    /** A move or removal is being sent: other edits wait. */
    busy: false,
    error: "",
  };
  load(s, cx);
  return s;
}

/** Reads the queue (and its hearts). @param {ReturnType<typeof upNextState>} s @param {Context} cx */
function load(s, cx) {
  cx.spawn(async cx => {
    try {
      s.room = currentRoom();
      s.rows = s.room ? await sonosQueueAfter(s.room)
        : ((await api(cx, "GET", "/me/player/queue"))?.queue ?? []).map((/** @type {any} */ q) => ({
          uri: q.uri, title: q.name,
          artist: q.artists?.map((/** @type {{ name: string }} */ a) => a.name).join(", ") || q.show?.name || "",
        }));
      cx.notify();
      await loadLikes(s, s.rows.map(r => r.uri).filter(u => u.startsWith("spotify:track:")), cx);
    } catch (e) { s.rows ??= []; s.error = message(e); }
    cx.notify();
  });
}

/** Plays row `i` by skipping to it, through the panel (it routes Sonos, Connect and the desktop app). @param {number} i */
function skipTo(i) {
  setShared(SKIP_KEY, { times: i + 1, at: Date.now() });
  run("spotify-sidebar.skip-picked");
  closeOverlay(props().overlay);
}

/** Sends a Sonos queue edit, then reads the queue again. @param {ReturnType<typeof upNextState>} s @param {() => Promise<void>} edit @param {Context} cx */
function editQueue(s, edit, cx) {
  if (s.busy) { return; }
  s.busy = true;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try { await edit(); run("spotify-sidebar.queue-changed"); }
    catch (e) { s.error = message(e); }
    s.busy = false;
    load(s, cx);
  });
}

/** @param {ReturnType<typeof upNextState>} s @param {Theme} t */
export function upNextView(s, t) {
  const root = v_flex().id("spotify-upnext").size_full().min_h(0).p(14).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center().gap(10)
      .child(div().flex_1().text_size(15).font_semibold().child("Up next"))
      // Spotify's Design Guidelines: attribute Spotify content with its logo.
      .child(svg("mods/spotify-sidebar/spotify-logo.svg").w(70).h(19).text_color(t.muted))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .child(div().text_size(11).text_color(t.dim).child(s.room
      ? `The ${s.room} queue. Hover a song to move or remove it.`
      : "Spotify's queue, as far as Spotify shares it. Rearranging works on Sonos rooms only."));
  const list = v_flex().id("upnext-list").flex_1().min_h(0).gap(1).pr(12).overflow_y_scrollbar().mode("always");
  const rows = s.rows ?? [];
  const room = s.room;
  rows.forEach((q, i) => {
    const key = `q-${i}`, hovered = s.hover === key;
    /** @param {string} id @param {string} text @param {string} tip @param {() => Promise<void>} edit */
    const b = (id, text, tip, edit) => h_flex().id(`${key}-${id}`).h(20).px(6).flex_none().items_center().rounded(4)
      .text_size(11).text_color(t.muted).cursor_pointer().hover(h => h.bg(t.raised).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); editQueue(s, edit, cx); }).child(text);
    const row = h_flex().id(key).h(26).flex_none().px(6).gap(8).items_center().rounded(4).cursor_pointer()
      .hover(h => h.bg(t.hover)).tooltip("Play this song now").on_click(() => skipTo(i)).on_hover(tracking(s, key))
      .child(div().w(22).flex_none().text_size(11).text_color(t.dim).child(String(i + 1)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).child([q.title, q.artist].filter(Boolean).join(" — ")));
    // One gapless group: a gap between buttons would show the row's tooltip instead.
    const actions = h_flex().flex_none().items_center();
    const n = q.n;
    if (room && n && hovered) {
      actions.when(i > 0, el => el.child(b("next", "Play next", "Move right after the current song", () => sonosMove(room, n, rows[0].n ?? n))))
        .when(i > 0, el => el.child(b("up", "↑", "Move up", () => sonosMove(room, n, n - 1))))
        .when(i < rows.length - 1, el => el.child(b("down", "↓", "Move down", () => sonosMove(room, n, n + 2))))
        .child(b("remove", "✕", "Remove from the queue", () => sonosRemove(room, n)));
    }
    if (q.uri.startsWith("spotify:track:") && (hovered || s.liked.has(q.uri))) { actions.child(likeButton(s, q.uri, key, t)); }
    list.child(row.child(actions));
  });
  if (!rows.length) { list.child(div().px(6).pt(8).text_size(12).text_color(t.muted).child(s.rows ? "Nothing queued." : "Loading…")); }
  return root.child(list).when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)));
}
