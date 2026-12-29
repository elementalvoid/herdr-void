import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";

import { keys, settings } from "herdr";
import { isHot, scrollDistance, trackHot } from "./display.js";
import { formatShortcut } from "./shortcut.js";
import { openSettings } from "./settings.js";
import { openPlaylists } from "./playlists.js";
import { openSearch } from "./search.js";
import { openDetails, playSlot } from "./details.js";
import { openUpNext } from "./upnext.js";
import { deviceIcon, deviceName } from "./devices.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("./main.js").default} Mini */
/** @typedef {Record<string, Color>} Theme Herdr's theme colors, all #rrggbb. */
/** @typedef {import("./spotify").Player} Player */

/** The terminal font (JetBrains Mono unless the layout or settings pick another). */
const mono = () => String(settings()?.font_family || "JetBrains Mono");
/** @param {string} name @param {number} size */
const icon = (name, size) => svg(`mods/spotify-sidebar/${name}.svg`).size(size).flex_none();
/** @param {string} text @param {number} size @param {Color} color */
const label = (text, size, color) => div().min_w(0).truncate().text_size(size).text_color(color).child(text);
// A key as Herdr's own labels write it ("ctrl-cmd-p": "⌃⌘P"). `mac` is the view's: the local OS.
/** @param {string} command @param {ReturnType<typeof keys>} bindings @param {boolean} mac */
function globalChord(command, bindings, mac) {
  const key = bindings.find(binding => binding.section === "global" && binding.action === `spotify-sidebar.${command}`);
  return key ? formatShortcut(key.keys, mac) : undefined;
}


// Measure the natural unwrapped label and the actual space left by its siblings.
/** @param {Mini} v @param {string} id @param {string} text @param {number} size @param {Color} color @param {{ bold?: boolean }} [opts] */
function marquee(v, id, text, size, color, { bold = false } = {}) {
  let m = v.marquees.get(id);
  if (!m || m.text !== text) {
    if (m) { m.motion = null; }
    m = { text, generation: (m?.generation ?? 0) + 1 };
    v.marquees.set(id, m);
  }
  const key = `${id}-${m.generation}`;
  /** @param {"natural" | "clip"} part */
  const measure = part => (/** @type {import("gpui-kit").Size} */ bounds, /** @type {Context} */ cx) => {
    if (v.marquees.get(id) !== m || bounds.width === m[part]) { return; }
    m[part] = bounds.width;
    cx.notify();
  };
  const distance = scrollDistance(m.natural, m.clip, Number(settings()?.zoom) || 1);
  const line = div().id(`${key}-text`).flex_none().relative().whitespace_nowrap()
    .text_size(size).text_color(color).when(bold, el => el.font_semibold())
    .on_size_change(measure("natural")).child(text);
  // Scroll only while the pointer is over the player.
  if (distance > 1 && v.hovered) { line.loop("left", { from: 0, to: -distance, period: Math.max(5200, distance * 150), easing: "linear" }); }
  return h_flex().id(`${key}-clip`).w_full().min_w(0).overflow_hidden()
    .on_size_change(measure("clip")).child(line);
}

/**
 * @typedef {{ glyph?: string, size?: number, primary?: boolean, disabled?: boolean, pressed?: boolean, text?: string, tooltip?: boolean, onHover?: (hovered: boolean, cx: Context) => void }} ButtonOptions
 * @param {Theme} t @param {string} id @param {string} title @param {(cx: Context) => void} action @param {ButtonOptions} [opts]
 */
function button(t, id, title, action, { glyph, size = 24, primary = false, disabled = false, pressed = false, text, tooltip = true, onHover } = {}) {
  // Over the art (t.backing set): a dark circle behind each glyph, so it reads on bright covers.
  let el = h_flex().id(id).h(size).flex_none().items_center().justify_center().rounded(primary || t.backing ? size / 2 : 5)
    .text_size(12).gap(6).text_color(primary ? t.accent_foreground : t.foreground)
    .role("button").accessibility_label(title).on_hover(trackHot(id, onHover));
  if (tooltip) { el = el.tooltip(title); }
  el = text ? el.px(8) : el.w(size);
  if (primary) { el = el.bg(t.accent); }
  else if (pressed) { el = el.bg(t.hover); }
  else if (t.backing) { el = el.bg(t.backing); }
  // The glyph's hover ink is set here: an svg doesn't follow the hover style's text color.
  const ink = !primary && !disabled && isHot(id) ? t.ink ?? t.foreground : null;
  if (glyph) { el = el.child(icon(glyph, size >= 36 ? 19 : 14).when(ink !== null, s => s.text_color(/** @type {Color} */ (ink))).when(glyph === "spinner", s => s.text_color(t.working).spin(900))); }
  if (text) { el = el.child(text); }
  if (disabled) { return el.opacity(0.4); }
  return el.cursor_pointer().hover(s => primary ? s.opacity(0.85) : s.bg(t.hover).text_color(t.ink ?? t.foreground))
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); });
}

// A toolbar button: just its icon. Its name shows in one label after the icons (see panel), so the
// icons never move and moving between them can't slide one out from under the pointer.
/** @param {Mini} v @param {Theme} t @param {"playlists" | "search" | "device"} id @param {string} glyph @param {string} text @param {() => void} action */
function toolButton(v, t, id, glyph, text, action) {
  // A popup opening under the pointer swallows the toolbar's hover-out, so clear the name on click.
  return button({ ...t, foreground: t.muted, ink: t.foreground }, id, text, cx => { v.toolHovered = null; cx.notify(); action(); }, { glyph, size: 22,
    disabled: Boolean(v.player.signin), tooltip: false, onHover: hovered => { if (hovered) { v.toolHovered = id; } } });
}

// The controls drawn over the art (see controls()).
const ART_BUTTONS = new Set(["previous", "toggle", "next", "like", "shuffle", "repeat"]);

// Spotify's green marks shuffle/repeat as on, over the art whatever the theme.
const ON = "#1ed760";

/** @param {Mini} v @param {Theme} t */
function controls(v, t) {
  const s = v.player;
  const bindings = keys();
  const off = !v.mac || !s.running;
  /** @param {string} cmd @param {string} glyph @param {string} tip @param {{ size?: number, disabled?: boolean, on?: boolean }} [opts] */
  const control = (cmd, glyph, tip, { size = 36, disabled = off, on = false } = {}) => {
    const key = globalChord(cmd, bindings, v.mac);
    // A click belongs to the glyph that was drawn, even if a poll changed the model since.
    let action = cmd;
    if (cmd === "toggle") { action = s.running && s.playing ? "pause" : "play"; }
    return button(on ? { ...t, foreground: `${ON}bf`, ink: ON } : t, cmd, key ? `${tip} (${key})` : tip, cx => v.control(action, cx), {
      glyph, disabled, pressed: v.pressed === cmd, size, primary: cmd === "toggle",
    });
  };
  const group = h_flex().items_center().gap(10).flex_none()
    .child(control("previous", "previous", "Previous track"))
    .child(control("toggle", s.playing ? "pause" : "play", s.playing ? "Pause" : "Play", { size: 46, disabled: !v.mac }))
    .child(control("next", "next", "Next track"));
  const liked = s.track ? v.liked.get(s.track.id) : null;
  const repeat = { off: "Repeat: off", context: "Repeat: playlist or album", track: "Repeat: this track" }[s.repeat ?? "off"];
  return {
    group,
    like: control("like", liked ? "like-filled" : "like", liked ? "Remove from Liked Songs" : "Save to Liked Songs",
      { size: 30, disabled: off || liked == null, on: Boolean(liked) }),
    shuffle: control("shuffle", "shuffle", s.shuffle ? "Shuffle: on" : "Shuffle: off", { size: 30, on: s.shuffle }),
    repeat: control("repeat", s.repeat === "track" ? "repeat-one" : "repeat", repeat, { size: 30, on: s.repeat !== "off" && s.repeat != null }),
  };
}

// Spotify closed: an inert, dimmed track keeps the row (and the panel's spacing) in place.
/** @param {Mini} v @param {Theme} t */
function volume(v, t) {
  const on = v.player.running === true;
  const level = v.dragVolume ?? v.player.volume ?? 0;
  // The thumb stays (it's what drags) but shows only while the row is hovered or dragged.
  const thumb = v.volumeHovered || v.dragVolume != null ? 1 : 0;
  const slider = on ? Slider.new(v.volume).w_full().child(
    SliderTrack.new(v.volume).h(16).w_full().flex().items_center().cursor_pointer().child(
      SliderIndicator.new(v.volume).relative().w_full().h(3).rounded(2).bg(t.border)
        .range_style(fill => fill.bg(t.muted).rounded(2))
        .child(SliderThumb.new(v.volume).id("volume-thumb").size(10).rounded(5).bg(t.muted).ml(-5).mt(-4).opacity(thumb))))
    : h_flex().h(16).w_full().items_center().child(div().w_full().h(3).rounded(2).bg(t.border));
  return h_flex().id("volume").gap(10).items_center().h(20).when(!on, el => el.opacity(0.4))
    .on_hover((hovered, cx) => { if (v.volumeHovered !== hovered) { v.volumeHovered = hovered; cx.notify(); } })
    .tooltip(on ? `Volume ${level}%` : "Volume")
    .child(div().text_color(t.muted).child(icon("volume", 13)))
    .child(div().flex_1().min_w(0).child(slider));
}

/**
 * The progress bar: a 12px hit area around the 3px bar. Press seeks there, or drag (even past the bar)
 * and release. A dot like the volume thumb marks the spot while it's hovered or dragged.
 * @param {Mini} v @param {Theme} t @param {number} duration 0 with no timed track. @param {number} fraction
 */
function seekBar(v, t, duration, fraction) {
  const live = duration > 0 && v.player.running === true;
  const dot = live && (v.seekHovered || v.seekDrag != null);
  return div().id("seek").w_full().h(12).flex().items_center().when(live, el => el.cursor_pointer()
    .on_hover((hovered, cx) => { if (v.seekHovered !== hovered) { v.seekHovered = hovered; cx.notify(); } })
    .on_mouse_down("left", (e, cx) => {
      const at = along(e);
      if (at === null) { return; }
      v.seekDrag = at;
      cx.notify();
    })
    .on_window_mouse_move((e, cx) => {
      if (v.seekDrag == null) { return; }
      // Released outside the window, where no release arrives: drop the drag on the next move.
      if (e.pressed_button !== "left") { v.seekDrag = null; cx.notify(); return; }
      const at = along(e);
      if (at !== null && at !== v.seekDrag) { v.seekDrag = at; cx.notify(); }
    })
    .on_window_mouse_up("left", (e, cx) => {
      if (v.seekDrag == null) { return; }
      const at = along(e) ?? v.seekDrag;
      v.seekDrag = null;
      v.control("seek", cx, at * duration);
    }))
    .child(div().relative().w_full().h(3).rounded(2).bg(t.border).when(!duration, el => el.opacity(0.4))
      .child(div().w(`${fraction * 100}%`).h_full().rounded(2).bg(t.accent))
      // Centered on the bar's end, as the volume thumb is on its fill.
      .when(dot, el => el.child(div().absolute().left(`${fraction * 100}%`).top(-4).ml(-5).size(10).rounded(5).bg(t.accent))));
}

/**
 * How far along an element a pointer event is, 0 to 1 (clamped, so a drag past either end holds there);
 * null before the element is painted.
 * @param {{ local_position?: { x: number }, bounds?: { width: number } }} e
 */
const along = e => e.local_position && e.bounds?.width ? Math.min(1, Math.max(0, e.local_position.x / e.bounds.width)) : null;

/** @param {number | undefined} seconds */
function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Height of Up next: its label and one 20px row per queued song (at least one, for "Nothing queued").
 * 0 with nothing playing: the section is left out. main.js sizes the docked panel with it.
 * @param {Mini} v
 */
export const upNextHeight = v => v.player.track ? 14 + 1 + Math.max(1, v.queue.length) * 21 : 0;

// Controls drawn over the art: white on a dark scrim, whatever the theme. Each also sits on its own
// dark circle (backing), darker on hover: a lighter hover would wash the white glyph out on bright art.
/** @param {Theme} t @returns {Theme} */
// The glyph is 75% white at rest and full white on hover (`ink`), so the hover shows on any art.
const overArt = t => ({ ...t, foreground: "#ffffffbf", ink: "#ffffff", backing: "#00000073", hover: "#000000c0", accent: "#ffffff", accent_foreground: "#000000" });

/** @param {Mini} v @param {Theme} t */
export function panel(v, t) {
  const s = v.player, track = s.track;
  const title = track?.title || "Spotify";
  const subtitle = track?.artist || s.error || (s.running === false ? "Press play to resume" : "");
  // No track: the status (error, "Press play to resume") stands alone.
  const line = track ? [title, subtitle].filter(Boolean).join(" — ") : subtitle || title;
  const root = v_flex().id("spotify-panel").size_full().min_h(0).px(10).pt(10).gap(8).bg(t.chrome).text_color(t.foreground)
    .on_size_change((size, cx) => v.resized(size, cx))
    .on_hover((hovered, cx) => { v.hovered = hovered; if (hovered) { v.wakeOnHover();  }cx.notify(); });
  // Full-width square art; signed out, clicking it opens settings. Controls show over it on hover.
  const sleeve = v.cover ? image(v.cover) : image("mods/spotify-sidebar/record.svg");
  // Only presses of the art's own buttons keep it up; volume and seek sends must not flash it.
  const showControls = v.coverHovered || ART_BUTTONS.has(v.pressed ?? "");
  const c = controls(v, overArt(t));
  // A dialog opening over the pointer swallows the cover's hover-out: hide the controls when one opens.
  /** @param {() => void} open @returns {(cx: Context) => void} */
  const dialog = open => cx => { v.coverHovered = false; cx.notify(); open(); };
  const art = div().id("cover").relative().w_full().h(v.coverSize()).flex_none().rounded(6).overflow_hidden()
    // No tooltip when signed in: it would pop up as the pointer leaves a control over the art.
    .when(Boolean(s.signin), el => el.cursor_pointer().tooltip("Sign in to Spotify").on_click(() => openSettings()))
    .on_hover((hovered, cx) => { v.coverHovered = hovered; cx.notify(); })
    .child(sleeve.size_full())
    .when(showControls && !s.signin, el => el.child(h_flex().absolute().top(0).left(0).size_full().bg("#0000008c")
      .items_center().justify_center().child(c.group)
      .child(h_flex().absolute().top(6).left(0).w_full().justify_center().gap(4)
        .child(button(overArt(t), "open", "Open album in Spotify", cx => v.openAlbum(cx), { glyph: "open", size: 30, disabled: !v.mac || !track }))
        // Details need a track URI; an episode has none.
        .child(button(overArt(t), "details", "Song details", dialog(() => openDetails(String(track?.id))),
          { glyph: "info", size: 30, disabled: !track?.id?.startsWith("spotify:track:") })))
      .child(div().absolute().top(6).left(6).child(button(overArt(t), "settings", "Spotify settings", dialog(openSettings), { glyph: "settings", size: 30 })))
      .child(div().absolute().top(6).right(6).child(c.like))
      .child(div().absolute().bottom(6).left(6).child(c.shuffle))
      .child(div().absolute().bottom(6).right(6).child(c.repeat))));
  // No track: a dimmed empty bar keeps the panel's height stable.
  const timed = track?.duration > 0;
  // While the bar is dragged, it and the time show the dragged spot; the seek is sent on release.
  const dragged = timed && v.seekDrag != null ? v.seekDrag : null;
  const position = timed ? (dragged ?? Math.max(0, v.position() / track.duration)) * track.duration : 0;
  const fraction = timed ? position / track.duration : 0;
  const bar = seekBar(v, t, timed ? track.duration : 0, fraction);
  const context = v.contextName();
  const info = v_flex().flex_none().gap(1)
    .child(h_flex().gap(10).items_end()
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(track ? marquee(v, "player-line", line, 12, t.foreground, { bold: true }) : label(line, 12, t.muted))
        .child(bar))
      // Monospace digits, so the time doesn't shift as they change.
      .child(div().flex_none().pb(1).text_size(11).font_family(mono()).text_color(t.muted).child(timed ? clock(position) : "")))
    // Always 14px, so the panel's height doesn't jump between tracks.
    .child(div().h(14).child(context ? label(`from ${context}`, 11, t.dim) : ""));
  root.child(art).child(info).child(volume(v, t)).when(Boolean(s.track), el => el.child(upNext(v, t)));
  // The toolbar: Playlists, Search and device icons, then the hovered one's name.
  /** @param {boolean} hovered @param {Context} cx */
  const leave = (hovered, cx) => { if (!hovered && v.toolHovered) { v.toolHovered = null; cx.notify(); } };
  const d = s.device;
  const names = { playlists: "Playlists", search: "Search", device: d ? deviceName(d) : "No active device" };
  // Moving to this computer or connecting a LAN device can take several seconds (starting the app,
  // waiting for the device): say so.
  const moving = v.pressed === "this-computer" || v.pressed === "connect";
  const movingText = v.pressed === "connect" ? `Connecting ${v.connecting}…` : "Moving to this computer…";
  return root.child(h_flex().h(22).flex_none().gap(6).items_center()
    .child(h_flex().id("tools").gap(2).items_center().on_hover(leave)
      .child(toolButton(v, t, "playlists", "playlist", names.playlists, () => openPlaylists(s.context)))
      .child(toolButton(v, t, "search", "search", names.search, () => openSearch()))
      .child(toolButton(v, t, "device", moving ? "spinner" : deviceIcon(d?.type ?? "Computer"), names.device, () => v.openDevices())))
    .when(moving, el => el.child(label(movingText, 12, t.muted)))
    .when(!moving && Boolean(v.toolHovered), el => el.child(label(names[v.toolHovered], 12, t.foreground))));
}

// The next tracks, up to three; the panel shrinks to fit them.
/** @param {Mini} v @param {Theme} t */
function upNext(v, t) {
  const box = v_flex().h(upNextHeight(v)).flex_none().gap(1)
    .child(h_flex().id("up-next").h(14).gap(5).items_center().self_start().text_size(12).font_semibold().text_color(t.muted)
      .cursor_pointer().hover(h => h.text_color(t.foreground))
      .tooltip("Show the whole queue").on_click(() => openUpNext()).on_hover(trackHot("up-next"))
      .child(icon("queue", 12).when(isHot("up-next"), s => s.text_color(t.foreground))).child("Up next"));
  v.queue.forEach((q, i) => {
    // No row tooltip (it would cover the rows below): a hovered row shows a play glyph at its end that carries it.
    box.child(h_flex().id(`next-${i}`).h(20).flex_none().px(4).ml(-4).mr(-4).gap(4).items_center().rounded(4).cursor_pointer()
      .hover(h => h.bg(t.hover)).on_hover(trackHot(`next-${i}`))
      .on_click((_e, cx) => v.control("skip", cx, i + 1))
      .child(div().flex_1().min_w(0).child(label([q.title, q.artist].filter(Boolean).join(" — "), 12, t.muted)))
      .when(isHot(`next-${i}`), el => el.child(playSlot(`next-${i}-play`, "Skip to this song", t, 16))));
  });
  if (!v.queue.length) { box.child(label("Nothing queued", 12, t.dim)); }
  return box;
}
