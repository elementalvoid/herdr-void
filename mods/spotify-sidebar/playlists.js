// The Playlists dialog: the same mod opened with props { view: "playlists", context }.
// It doesn't play anything itself: it leaves the URI in PLAY_KEY and runs spotify-sidebar.play-picked,
// and the sidebar plays it with the Web API or, for a restricted device, the desktop app.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, openOverlay, props, run, setShared } from "herdr";
import { api } from "./web.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ uri: string, name: string, owner: string, total: number | null }} Playlist */

export const PLAY_KEY = "spotify-sidebar.play";
const PAGES = 4; // 50 playlists a page: up to 200.
// Kept for the session (module scope, shared by every copy) so reopening costs no requests.
/** @type {{ list: Playlist[], at: number } | null} */
let cache = null;
const FRESH_MS = 5 * 60 * 1000;

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

/** @param {string | undefined} context The URI playing now, highlighted in the list. */
export function openPlaylists(context) {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "playlists", context: context ?? null }, width: 380, height: 480 });
}

/** @param {any} p @returns {Playlist} */
const toPlaylist = p => ({
  uri: p.uri, name: p.name || "Untitled",
  owner: p.owner?.display_name || p.owner?.id || "",
  total: p.items?.total ?? p.tracks?.total ?? null,
});

/** @param {Context} cx */
export function playlistsState(cx) {
  const s = {
    /** @type {Playlist[] | null} null while loading. */
    list: cache?.list ?? null,
    error: "",
    filter: InputState.new({ placeholder: "Filter playlists" }),
  };
  s.filter.on("change", (_e, cx) => cx.notify());
  s.filter.on("submit", (_e, cx) => { const first = visible(s)[0]; if (first) { play(first);  }cx.notify(); });
  s.filter.focus();
  if (cache && Date.now() - cache.at < FRESH_MS) { return s; }
  cx.spawn(async cx => {
    try {
      /** @type {Playlist[]} */
      const list = [];
      for (let page = 0; page < PAGES; page++) {
        const r = await api(cx, "GET", "/me/playlists", { query: { limit: "50", offset: String(page * 50) } });
        list.push(...(r?.items ?? []).filter(Boolean).map(toPlaylist));
        if (!r?.next) { break; }
      }
      cache = { list, at: Date.now() };
      s.list = list;
    } catch (e) {
      s.error = message(e);
      s.list ??= [];
    }
    cx.notify();
  });
  return s;
}

/** @param {ReturnType<typeof playlistsState>} s */
function visible(s) {
  const q = s.filter.value().trim().toLowerCase();
  return (s.list ?? []).filter(p => !q || p.name.toLowerCase().includes(q) || p.owner.toLowerCase().includes(q));
}

/** @param {Playlist} p */
function play(p) {
  // The sidebar plays it: it knows the device (and whether the desktop app must send it).
  setShared(PLAY_KEY, { uri: p.uri, at: Date.now() });
  run("spotify-sidebar.play-picked");
  closeOverlay(props().overlay);
}

/** @type {import("gpui-kit").Color[]} */
const HUES = ["#2b594b", "#61455b", "#635035", "#355269", "#564a70"];

/** @param {ReturnType<typeof playlistsState>} s @param {Theme} t */
export function playlistsView(s, t) {
  const playing = props()?.context;
  const list = v_flex().id("playlists").flex_1().min_h(0).overflow_y_scrollbar();
  const shown = visible(s);
  for (const p of shown) {
    const hue = HUES[[...p.uri].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length];
    const now = p.uri === playing;
    list.child(h_flex().id(`pl-${p.uri}`).h(42).flex_none().px(6).gap(10).items_center().rounded(6).cursor_pointer()
      .hover(h => h.bg(t.hover)).on_click(() => play(p))
      .child(h_flex().size(30).flex_none().rounded(4).bg(hue).text_color("#ffffff").items_center().justify_center()
        .child(svg("mods/spotify-sidebar/playlist.svg").size(15)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).text_color(now ? t.accent : t.foreground).font_medium().child(p.name))
        .child(div().truncate().text_size(11).text_color(t.muted)
          .child([p.owner, p.total == null ? "" : `${p.total} tracks`].filter(Boolean).join(" · ")))));
  }
  if (s.list === null) { list.child(div().px(6).text_size(12).text_color(t.muted).child("Loading playlists…")); }
  else if (!shown.length && !s.error) { list.child(div().px(6).text_size(12).text_color(t.muted)
    .child(s.list.length ? "No playlist matches." : "You have no playlists yet.")); }
  return v_flex().id("spotify-playlists").size_full().min_h(0).p(14).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center().gap(10)
      .child(div().flex_1().text_size(15).font_semibold().child("Playlists"))
      // Spotify's Design Guidelines: attribute Spotify content with its logo.
      .child(svg("mods/spotify-sidebar/spotify-logo.svg").w(70).h(19).text_color(t.muted))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .child(Input.new(s.filter).w_full().h(30).px(9).rounded(6).bg(t.background)
      .border_1().border_color(t.input).text_size(13).text_color(t.foreground))
    .child(list)
    .when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)));
}
