// The Playlists dialog: the same mod opened with props { view: "playlists", context }.
// It doesn't play anything itself: it leaves the URI in PLAY_KEY and runs spotify-sidebar.play-picked,
// and the sidebar plays it with the Web API or, for a restricted device, the desktop app.
// Pins: playlists /me/playlists leaves out (Spotify's own, like Discover Weekly), added by pasting a
// link in the filter and pressing the pin button. Kept in config.json as `pinned: [{ uri, name }]`.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, openOverlay, props, readTextFile, run, setShared, writeTextFile } from "herdr";
import { api, configFile, readConfig } from "./web.js";
import { playlistUriOf } from "./results.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ uri: string, name: string, owner: string, total: number | null, pinned?: boolean }} Playlist */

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
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "playlists", context: context ?? null }, width: 460, height: 520 });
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
    filter: InputState.new({ placeholder: "Filter, or paste a playlist link to pin" }),
    /** @type {Playlist[]} */
    pinned: [],
    pinning: false,
  };
  s.filter.on("change", (_e, cx) => cx.notify());
  s.filter.on("submit", (_e, cx) => {
    if (playlistUriOf(s.filter.value())) { pin(s, cx); return; }
    const first = visible(s)[0];
    if (first) { play(first); }
    cx.notify();
  });
  s.filter.focus();
  cx.spawn(async cx => {
    try { s.pinned = pinsOf(readConfig(await readTextFile(configFile()))); }
    catch (e) { s.error = message(e); }
    cx.notify();
  });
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

/** @param {Record<string, unknown>} config @returns {Playlist[]} */
const pinsOf = config => (Array.isArray(config.pinned) ? config.pinned : [])
  .filter(p => typeof p?.uri === "string")
  .map(p => /** @type {Playlist} */ ({ uri: p.uri, name: typeof p.name === "string" && p.name ? p.name : "Pinned playlist", owner: "Pinned", total: null, pinned: true }));

/** Pins first. @param {ReturnType<typeof playlistsState>} s */
function visible(s) {
  const q = s.filter.value().trim().toLowerCase();
  const pins = new Set(s.pinned.map(p => p.uri));
  return [...s.pinned, ...(s.list ?? []).filter(p => !pins.has(p.uri))]
    .filter(p => !q || p.name.toLowerCase().includes(q) || p.owner.toLowerCase().includes(q));
}

/** Rewrites config.json's pins, keeping everything else in it. @param {(pins: any[]) => any[]} change */
async function savePins(change) {
  const text = await readTextFile(configFile());
  const config = readConfig(text);
  const pinned = change(Array.isArray(config.pinned) ? config.pinned : []);
  await writeTextFile(configFile(), `${JSON.stringify({ ...config, pinned }, null, 2)}\n`, text);
  return pinsOf({ pinned });
}

/** Pins the playlist linked in the filter, named from the Web API when it can read it. @param {ReturnType<typeof playlistsState>} s @param {Context} cx */
function pin(s, cx) {
  const uri = playlistUriOf(s.filter.value());
  if (!uri || s.pinning) { return; }
  s.pinning = true;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      let name = "";
      // Newer Client IDs can't read Spotify-owned playlists; they still play.
      try { name = (await api(cx, "GET", `/playlists/${uri.split(":")[2]}`, { query: { fields: "name" } }))?.name ?? ""; }
      catch { /* Pinned without a name. */ }
      s.pinned = await savePins(pins => [...pins.filter(p => p?.uri !== uri), { uri, name }]);
      s.filter.set_value("");
    } catch (e) { s.error = message(e); }
    s.pinning = false;
    cx.notify();
  });
}

/** @param {ReturnType<typeof playlistsState>} s @param {Playlist} p @param {Context} cx */
function unpin(s, p, cx) {
  s.error = "";
  cx.spawn(async cx => {
    try { s.pinned = await savePins(pins => pins.filter(x => x?.uri !== p.uri)); }
    catch (e) { s.error = message(e); }
    cx.notify();
  });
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
  const list = v_flex().id("playlists").flex_1().min_h(0).pr(12).overflow_y_scrollbar().mode("always");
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
          .child([p.owner, p.total == null ? "" : `${p.total} tracks`].filter(Boolean).join(" · "))))
      .when(Boolean(p.pinned), el => el.child(h_flex().id(`unpin-${p.uri}`).size(24).flex_none().items_center().justify_center()
        .rounded(5).text_color(t.accent).cursor_pointer().tooltip("Unpin").hover(h => h.bg(t.raised))
        .on_click((_e, cx) => { cx.stop_propagation(); unpin(s, p, cx); })
        .child(svg("mods/spotify-sidebar/pin.svg").size(14)))));
  }
  const link = playlistUriOf(s.filter.value());
  if (s.list === null) { list.child(div().px(6).text_size(12).text_color(t.muted).child("Loading playlists…")); }
  else if (link) { list.child(div().px(6).text_size(12).text_color(t.muted)
    .child(s.pinning ? "Pinning…" : "Press Enter or the pin button to pin this playlist.")); }
  else if (!shown.length && !s.error) { list.child(div().px(6).text_size(12).text_color(t.muted)
    .child(s.list.length ? "No playlist matches." : "You have no playlists yet.")); }
  return v_flex().id("spotify-playlists").size_full().min_h(0).p(14).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center().gap(10)
      .child(div().flex_1().text_size(15).font_semibold().child("Playlists"))
      // Spotify's Design Guidelines: attribute Spotify content with its logo.
      .child(svg("mods/spotify-sidebar/spotify-logo.svg").w(70).h(19).text_color(t.muted))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .child(h_flex().gap(6).items_center()
      .child(Input.new(s.filter).flex_1().h(30).px(9).rounded(6).bg(t.background)
        .border_1().border_color(t.input).text_size(13).text_color(t.foreground))
      .child(h_flex().id("pin").size(30).flex_none().items_center().justify_center().rounded(6)
        .text_color(link ? t.accent : t.dim)
        .tooltip(link ? "Pin this playlist" : "Paste a playlist link to pin it")
        .when(Boolean(link), b => b.cursor_pointer().hover(h => h.bg(t.hover)).on_click((_e, cx) => pin(s, cx)))
        .child(svg("mods/spotify-sidebar/pin.svg").size(15))))
    .child(list)
    .when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)));
}
