// The Search dialog: the same mod opened with props { view: "search" }. Picking a result hands it to
// the sidebar (PLAY_KEY + spotify-sidebar.play-picked), like the Playlists dialog.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, openOverlay, props, run, setShared } from "herdr";
import { api, SpotifyError } from "./web.js";
import { PLAY_KEY } from "./playlists.js";
import { toHome, toResults } from "./results.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {import("./results.js").Result} Result */

const LIMIT = "5"; // per type; the API allows up to 10.
const DEBOUNCE_MS = 350;

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

// Suggestions are kept for every opening of the dialog for a while: they cost several requests.
const HOME_TTL_MS = 10 * 60000;
/** @type {{ at: number, results: Result[], note: string } | null} */
let home = null;

export function openSearch() {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "search" }, width: 420, height: 520 });
}

/** @param {Context} cx */
export function searchState(cx) {
  const s = {
    field: InputState.new({ placeholder: "Songs, albums, playlists" }),
    /** @type {Result[]} */
    results: [],
    searching: false,
    error: "",
    /** Bumped per keystroke; an older search's answer is dropped. */
    generation: 0,
    /** @type {Set<string>} Tracks added to the queue from this dialog. */
    queued: new Set(),
    /** @type {Set<string>} Result tracks saved in Liked Songs. */
    liked: new Set(),
    /** @type {Result[] | null} Suggestions shown before typing; null while loading. */
    home: /** @type {Result[] | null} */ (null),
    /** Why some suggestions are missing. */
    note: "",
  };
  s.field.on("change", (_e, cx) => search(s, cx));
  s.field.on("submit", (_e, cx) => { if (s.results[0]) { play(s.results[0]);  }cx.notify(); });
  s.field.focus();
  loadHome(s, cx);
  return s;
}

/** Fills s.home from the cache, or from listening history and searches built on it. @param {ReturnType<typeof searchState>} s @param {Context} cx */
function loadHome(s, cx) {
  cx.spawn(async cx => {
    if (!home || Date.now() - home.at > HOME_TTL_MS) {
      /** @type {unknown[]} */
      const errors = [];
      /** @param {string} path @param {Record<string, string>} query @returns {Promise<any>} */
      const get = (path, query) => api(cx, "GET", path, { query }).catch(e => { errors.push(e); return /** @type {any} */ (null); });
      const [recent, top, artists] = await Promise.all([
        get("/me/player/recently-played", { limit: "50" }),
        get("/me/top/tracks", { time_range: "short_term", limit: "10" }),
        get("/me/top/artists", { time_range: "medium_term", limit: "10" }),
      ]);
      // Three of the top ten artists, so suggestions change between openings.
      const picked = (artists?.items ?? []).filter(Boolean).map((/** @type {any} */ a) => [Math.random(), a])
        .sort((/** @type {any} */ x, /** @type {any} */ y) => x[0] - y[0]).slice(0, 3).map((/** @type {any} */ x) => x[1]);
      const more = await Promise.all(picked.map(async (/** @type {any} */ artist) =>
        ({ artist, found: await get("/search", { q: artist.name, type: "album,playlist", limit: LIMIT }) })));
      // A sign-in from before these scopes were asked for gets 403 on history.
      const forbidden = errors.some(e => e instanceof SpotifyError && e.kind === "forbidden");
      let note = errors.length ? message(errors[0]) : "";
      if (forbidden) { note = "Sign in again in Spotify settings to see suggestions from your listening."; }
      home = { at: Date.now(), results: toHome({ recent, top, more }), note };
      // Don't keep a failed load: the next opening tries again.
      if (errors.length) { home.at = 0; }
    }
    s.home = home.results;
    s.note = home.note;
    for (const u of await likedOf(cx, s.home.filter(x => x.kind === "track").map(x => x.uri))) { s.liked.add(u); }
    if (!s.field.value().trim()) { s.results = s.home; }
    cx.notify();
  });
}

/** @param {ReturnType<typeof searchState>} s @param {Context} cx */
function search(s, cx) {
  const generation = ++s.generation;
  const q = s.field.value().trim();
  if (!q) { s.results = s.home ?? []; s.searching = false; s.error = ""; cx.notify(); return; }
  s.searching = true;
  cx.notify();
  cx.spawn(async cx => {
    // Wait for typing to pause: each search costs a request.
    await cx.sleep(DEBOUNCE_MS);
    if (generation !== s.generation) { return; }
    try {
      const r = await api(cx, "GET", "/search", { query: { q, type: "track,album,playlist", limit: LIMIT } });
      if (generation !== s.generation) { return; }
      s.results = toResults(r);
      s.error = "";
      const liked = await likedOf(cx, s.results.filter(x => x.kind === "track").map(x => x.uri));
      if (generation !== s.generation) { return; }
      for (const u of liked) { s.liked.add(u); }
    } catch (e) {
      if (generation !== s.generation) { return; }
      s.error = message(e);
    }
    s.searching = false;
    cx.notify();
  });
}

/** Which of these track URIs are in Liked Songs; none when the check fails. @param {Context} cx @param {string[]} uris */
async function likedOf(cx, uris) {
  if (!uris.length) { return new Set(); }
  try {
    const r = await api(cx, "GET", "/me/library/contains", { query: { uris: uris.join(",") } });
    return new Set(uris.filter((_u, i) => r?.[i]));
  } catch { return new Set(); }
}

/** A song starts within its album, so playback carries on from it. @param {Result} r */
function play(r) {
  const picked = r.kind === "track" && r.context ? { uri: r.context, track: r.uri } : { uri: r.uri };
  setShared(PLAY_KEY, { ...picked, at: Date.now() });
  run("spotify-sidebar.play-picked");
  closeOverlay(props().overlay);
}

/** @param {ReturnType<typeof searchState>} s @param {Result} r @param {Context} cx */
function enqueue(s, r, cx) {
  s.error = "";
  cx.spawn(async cx => {
    try {
      await api(cx, "POST", "/me/player/queue", { query: { uri: r.uri } });
      s.queued.add(r.uri);
      run("spotify-sidebar.queue-changed");
    } catch (e) { s.error = message(e); }
    cx.notify();
  });
}

/** @type {Record<Result["kind"], string>} */
const HEADINGS = { track: "Songs", album: "Albums", playlist: "Playlists" };
/** @type {Record<Result["kind"], string>} */
const ICONS = { track: "play", album: "record-icon", playlist: "playlist" };

/** @param {ReturnType<typeof searchState>} s @param {Theme} t */
export function searchView(s, t) {
  const list = v_flex().id("results").flex_1().min_h(0).overflow_y_scrollbar();
  /** @type {string | null} */
  let section = null;
  for (const r of s.results) {
    const heading = r.section ?? HEADINGS[r.kind];
    if (heading !== section) {
      section = heading;
      list.child(h_flex().px(6).pt(8).pb(2).gap(6).items_center().text_size(11).text_color(t.dim)
        .child(svg(`mods/spotify-sidebar/${ICONS[r.kind]}.svg`).size(12)).child(heading));
    }
    const queued = s.queued.has(r.uri);
    list.child(h_flex().id(`r-${r.uri}`).h(40).flex_none().px(6).gap(10).items_center().rounded(6).cursor_pointer()
      .hover(h => h.bg(t.hover)).on_click(() => play(r))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(r.name))
        .child(div().truncate().text_size(11).text_color(t.muted).child(r.detail)))
      .when(s.liked.has(r.uri), el => el.child(svg("mods/spotify-sidebar/like-filled.svg").size(14).flex_none()
        .text_color(t.accent)))
      .when(r.kind === "track", el => el.child(h_flex().id(`q-${r.uri}`).h(24).px(8).flex_none().items_center().rounded(5)
        .text_size(11).text_color(queued ? t.accent : t.muted).tooltip(queued ? "Added to the queue" : "Add to the queue")
        .when(!queued, b => b.cursor_pointer().hover(h => h.bg(t.raised).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); enqueue(s, r, cx); }))
        .child(queued ? "Queued" : "+ Queue"))));
  }
  const q = s.field.value().trim();
  if (!s.results.length && !s.error) {
    let hint = s.home ? "Type to search Spotify." : "Loading suggestions…";
    if (q) { hint = s.searching ? "Searching…" : "Nothing found."; }
    list.child(div().px(6).pt(8).text_size(12).text_color(t.muted).child(hint));
  }
  if (!q && s.note) { list.child(div().px(6).pt(8).text_size(12).text_color(t.muted).child(s.note)); }
  return v_flex().id("spotify-search").size_full().min_h(0).p(14).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center().gap(10)
      .child(div().flex_1().text_size(15).font_semibold().child("Search"))
      // Spotify's Design Guidelines: attribute Spotify content with its logo.
      .child(svg("mods/spotify-sidebar/spotify-logo.svg").w(70).h(19).text_color(t.muted))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .child(Input.new(s.field).w_full().h(30).px(9).rounded(6).bg(t.background)
      .border_1().border_color(t.input).text_size(13).text_color(t.foreground))
    .child(list)
    .when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)));
}
