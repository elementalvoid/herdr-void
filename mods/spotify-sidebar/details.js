// The Details dialog: the same mod opened with props { view: "details", track }. Shows the song, its
// album (with the tracklist) and the artist's other releases. Playing hands the URI to the sidebar
// (PLAY_KEY + spotify-sidebar.play-picked), like the Playlists and Search dialogs.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, run, setShared } from "herdr";
import { api } from "./web.js";
import { PLAY_KEY } from "./playlists.js";
import { coverAsset, downloadCover } from "./display.js";
import { queueButtons } from "./queue.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);
/** @param {any[] | undefined} artists */
const names = artists => (artists ?? []).map(a => a.name).join(", ");
/** @param {number} ms */
const clock = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2019", "Mar 2019" or "Mar 8, 2019", as precise as Spotify knows it. @param {string} date @param {string} precision */
function released(date, precision) {
  const [y, m, d] = (date ?? "").split("-");
  if (precision === "day" && d) { return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`; }
  if (precision === "month" && m) { return `${MONTHS[Number(m) - 1]} ${y}`; }
  return y ?? "";
}

/** "Album", "Single" (Spotify counts EPs as singles) or "Compilation". @param {{ album_type?: string }} a */
const kindOf = a => ({ compilation: "Compilation", single: "Single" })[String(a.album_type)] ?? "Album";

/** @param {string} track The playing track's URI (spotify:track:…). */
export function openDetails(track) {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "details", track }, width: 560, height: 640 });
}

/** @param {Context} cx */
export function detailsState(cx) {
  const s = {
    /** @type {any} */ track: null,
    /** @type {any} */ album: null,
    /** @type {any[]} */ tracks: [],
    /** @type {any} */ artist: null,
    /** @type {any[]} */ others: [],
    /** @type {string | null} The album cover's asset path, once saved. */
    cover: null,
    /** @type {Set<string>} Track and album URIs saved in the library. */
    liked: new Set(),
    /** @type {Map<string, "busy" | "done">} Songs and albums queued from this dialog. */
    queued: new Map(),
    /** @type {string | null} The row under the pointer: it shows the queue buttons. */
    hover: null,
    error: "",
  };
  const id = /^spotify:track:([A-Za-z0-9]+)$/.exec(props()?.track ?? "")?.[1];
  if (!id) { s.error = "Details are only available for songs."; return s; }
  cx.spawn(async cx => {
    try {
      s.track = await api(cx, "GET", `/tracks/${id}`);
      cx.notify();
      const albumId = s.track.album.id, artistId = s.track.artists?.[0]?.id;
      // Side panels fail quietly: the song and album are what matter.
      /** @param {string} path @param {Record<string, string>} [query] @returns {Promise<any>} */
      const optional = (path, query) => artistId ? api(cx, "GET", path, { query }).catch(() => /** @type {any} */ (null)) : Promise.resolve(null);
      const [album, artist, others] = await Promise.all([
        api(cx, "GET", `/albums/${albumId}`),
        optional(`/artists/${artistId}`),
        optional(`/artists/${artistId}/albums`, { include_groups: "album,single", limit: "10" }),
      ]);
      s.album = album;
      s.artist = artist;
      s.others = (others?.items ?? []).filter((/** @type {any} */ a) => a && a.id !== albumId);
      // The album object carries the first 50 tracks; page the rest.
      s.tracks = album.tracks?.items ?? [];
      for (let next = album.tracks?.next, n = 0; next && n < 4; n++) {
        const page = await api(cx, "GET", `/albums/${albumId}/tracks`, { query: { limit: "50", offset: String(s.tracks.length) } });
        s.tracks.push(...(page?.items ?? []));
        next = page?.next;
      }
      cx.notify();
      // Saved by the sidebar unless the art came from a Sonos speaker; the sidebar prunes it later.
      const url = album.images?.[0]?.url, path = coverAsset(url);
      await Promise.all([
        loadLiked(s, cx),
        path ? downloadCover(String(url), path).then(() => { s.cover = path; }, () => { /* No cover then. */ }) : null,
      ]);
    } catch (e) { s.error = message(e); }
    cx.notify();
  });
  return s;
}

/**
 * Which shown tracks and albums are in the library, 40 URIs a request (the API's limit).
 * Best-effort: no hearts if it fails.
 * @param {ReturnType<typeof detailsState>} s @param {Context} cx
 */
async function loadLiked(s, cx) {
  const uris = [...new Set([s.album.uri, ...s.tracks.map(x => x.uri), ...s.others.map(a => a.uri)].filter(Boolean))];
  const chunks = [];
  for (let i = 0; i < uris.length; i += 40) { chunks.push(uris.slice(i, i + 40)); }
  try {
    const answers = await Promise.all(chunks.map(c => api(cx, "GET", "/me/library/contains", { query: { uris: c.join(",") } })));
    chunks.forEach((c, i) => c.forEach((uri, j) => { if (answers[i]?.[j]) { s.liked.add(uri); } }));
  } catch { /* No hearts. */ }
}

/** The filled heart shown on a liked song or saved album. @param {string} uri @param {string} id @param {Theme} t */
const heart = (uri, id, t) => h_flex().id(`liked-${id}`).flex_none().text_color(t.accent)
  .tooltip(uri.startsWith("spotify:track:") ? "In Liked Songs" : "Saved in your library")
  .child(svg("mods/spotify-sidebar/like-filled.svg").size(12));

/** Shows the queue buttons on the row under the pointer. @param {ReturnType<typeof detailsState>} s @param {string} key */
const tracking = (s, key) => (/** @type {boolean} */ hovered, /** @type {Context} */ cx) => {
  if (hovered) { s.hover = key; } else if (s.hover === key) { s.hover = null; } else { return; }
  cx.notify();
};

/** @param {string} uri A context (album) URI. @param {string} [track] Start it at this track. */
function play(uri, track) {
  setShared(PLAY_KEY, { uri, track, at: Date.now() });
  run("spotify-sidebar.play-picked");
  closeOverlay(props().overlay);
}

/** @param {string} text @param {Theme} t */
const heading = (text, t) => div().pt(6).text_size(11).font_semibold().text_color(t.dim).child(text.toUpperCase());

/** @param {ReturnType<typeof detailsState>} s @param {Theme} t */
export function detailsView(s, t) {
  const root = v_flex().id("spotify-details").size_full().min_h(0).p(14).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center().gap(10)
      .child(div().flex_1().text_size(15).font_semibold().child("Song details"))
      // Spotify's Design Guidelines: attribute Spotify content with its logo.
      .child(svg("mods/spotify-sidebar/spotify-logo.svg").w(70).h(19).text_color(t.muted))
      .child(div().text_size(11).text_color(t.dim).child("Esc")));
  if (s.error && !s.track) { return root.child(div().text_size(12).text_color(t.blocked).child(s.error)); }
  if (!s.track) { return root.child(div().text_size(12).text_color(t.muted).child("Loading…")); }
  const tr = s.track, al = s.album;
  // pr: room for the overlay scrollbar, so it doesn't cover the durations and years.
  const body = v_flex().id("details-body").flex_1().min_h(0).gap(6).pr(12).overflow_y_scrollbar().mode("always");

  // The song.
  const facts = [
    `Track ${tr.track_number}${al?.total_tracks ? ` of ${al.total_tracks}` : ""}${(al?.tracks?.items ?? []).some((/** @type {any} */ x) => x.disc_number > 1) ? ` · disc ${tr.disc_number}` : ""}`,
    clock(tr.duration_ms),
    tr.explicit ? "Explicit" : "",
    tr.external_ids?.isrc ? `ISRC ${tr.external_ids.isrc}` : "",
  ].filter(Boolean).join(" · ");
  body.child(h_flex().gap(12).items_start()
    .when(Boolean(s.cover), el => el.child(image(String(s.cover)).size(96).flex_none().rounded(6)))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(h_flex().gap(6).items_center()
        .child(div().min_w(0).text_size(16).font_semibold().child(tr.name))
        .when(s.liked.has(tr.uri), el => el.child(heart(tr.uri, "song", t))))
      .child(div().text_size(13).text_color(t.foreground).child(names(tr.artists)))
      .child(div().text_size(12).text_color(t.muted).child(tr.album?.name ?? ""))
      .child(div().text_size(11).text_color(t.dim).child(facts))));

  // The album.
  if (al) {
    const kind = kindOf(al);
    body.child(h_flex().items_center().gap(8)
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).items_end().child(heading(kind, t)).when(s.liked.has(al.uri), el => el.child(heart(al.uri, "album", t))))
        .child(div().text_size(12).text_color(t.muted).child(
          [released(al.release_date, al.release_date_precision), `${al.total_tracks} tracks`,
            clock(s.tracks.reduce((n, x) => n + (x.duration_ms ?? 0), 0))].filter(Boolean).join(" · "))))
      .child(h_flex().id("play-album").h(28).px(12).flex_none().items_center().gap(6).rounded(14).bg(t.accent)
        .text_size(12).text_color(t.accent_foreground).cursor_pointer().hover(h => h.opacity(0.85))
        .tooltip("Play the album from the start").on_click(() => play(al.uri))
        .child(svg("mods/spotify-sidebar/play.svg").size(12)).child(`Play ${kind.toLowerCase()}`))
      .child(queueButtons(s, al.uri, "album", t)));
    s.tracks.forEach((x, i) => {
      const now = x.id === tr.id;
      body.child(h_flex().id(`trk-${i}`).h(24).flex_none().px(6).gap(8).items_center().rounded(4).cursor_pointer()
        .hover(h => h.bg(t.hover)).tooltip("Play the album from this song").on_click(() => play(al.uri, x.uri))
        .on_hover(tracking(s, `trk-${i}`))
        .child(div().w(20).flex_none().text_size(11).text_color(now ? t.accent : t.dim).child(String(x.track_number)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(now ? t.accent : t.foreground)
          .child(names(x.artists) === names(al.artists) ? x.name : `${x.name} — ${names(x.artists)}`))
        .when(s.hover === `trk-${i}` || s.queued.has(x.uri), el => el.child(queueButtons(s, x.uri, `trk-${i}`, t)))
        .when(s.liked.has(x.uri), el => el.child(heart(x.uri, `trk-${i}`, t)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(clock(x.duration_ms))));
    });
    for (const c of al.copyrights ?? []) {
      body.child(div().text_size(10).text_color(t.dim).child(`${c.type === "P" ? "℗" : "©"} ${c.text.replace(/^[©℗]\s*|^\([CP]\)\s*/i, "")}`));
    }
  }

  // The artist.
  if (s.others.length) {
    body.child(heading(`More from: ${s.artist?.name ?? tr.artists?.[0]?.name ?? "the artist"}`, t));
    if (s.artist?.genres?.length) { body.child(div().text_size(12).text_color(t.muted).child(s.artist.genres.join(", "))); }
    s.others.forEach((a, i) => {
      body.child(h_flex().id(`alb-${i}`).h(24).flex_none().px(6).gap(8).items_center().rounded(4).cursor_pointer()
        .hover(h => h.bg(t.hover)).tooltip(`Play this ${kindOf(a).toLowerCase()}`).on_click(() => play(a.uri))
        .on_hover(tracking(s, `alb-${i}`))
        .child(h_flex().w(52).flex_none().h(16).justify_center().items_center().rounded(3).border_1().border_color(t.border)
          .text_size(10).text_color(a.album_type === "single" ? t.dim : t.muted).child(kindOf(a)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).child(a.name))
        .when(s.hover === `alb-${i}` || s.queued.has(a.uri), el => el.child(queueButtons(s, a.uri, `alb-${i}`, t)))
        .when(s.liked.has(a.uri), el => el.child(heart(a.uri, `alb-${i}`, t)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(a.release_date?.slice(0, 4) ?? "")));
    });
  }
  return root.child(body).when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)));
}
