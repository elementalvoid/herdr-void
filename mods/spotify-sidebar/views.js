import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";

import { keys, settings } from "herdr";
import { scrollDistance } from "./display.js";
import { formatShortcut } from "./shortcut.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("./main.js").default} Mini */
/** @typedef {Record<string, Color>} Theme Herdr's theme colors, all #rrggbb. */
/** @typedef {import("./spotify").Player} Player */

/** @param {string} name @param {number} size */
const icon = (name, size) => svg("mods/spotify-mini/" + name + ".svg").size(size).flex_none();
/** @param {string} text @param {number} size @param {Color} color */
const label = (text, size, color) => div().min_w(0).truncate().text_size(size).text_color(color).child(text);
/** @param {Player} s */
const canLike = s => Boolean(s.track?.id?.startsWith("spotify:track:"));
// A key as Herdr's own labels write it ("ctrl-cmd-p": "⌃⌘P"). `mac` is the view's: the local OS.
/** @param {string} command @param {ReturnType<typeof keys>} bindings @param {boolean} mac */
function globalChord(command, bindings, mac) {
  const key = bindings.find(binding => binding.section === "global" && binding.action === "spotify-mini." + command);
  return key ? formatShortcut(key.keys, mac) : undefined;
}


// Measure the natural unwrapped label and the actual space left by its siblings.
/** @param {Mini} v @param {string} id @param {string} text @param {number} size @param {Color} color @param {{ bold?: boolean }} [opts] */
function marquee(v, id, text, size, color, { bold = false } = {}) {
  let m = v.marquees.get(id);
  if (!m || m.text !== text) {
    if (m) m.motion = null;
    m = { text, generation: (m?.generation ?? 0) + 1 };
    v.marquees.set(id, m);
  }
  const key = id + "-" + m.generation;
  /** @param {"natural" | "clip"} part */
  const measure = part => (/** @type {import("gpui-kit").Size} */ bounds, /** @type {Context} */ cx) => {
    if (v.marquees.get(id) !== m || bounds.width === m[part]) return;
    m[part] = bounds.width;
    cx.notify();
  };
  const distance = scrollDistance(m.natural, m.clip, Number(settings()?.zoom) || 1);
  const line = div().id(key + "-text").flex_none().relative().whitespace_nowrap()
    .text_size(size).text_color(color).when(bold, el => el.font_semibold())
    .on_size_change(measure("natural")).child(text);
  // Scroll only while the pointer is over the player.
  if (distance > 1 && v.hovered) line.loop("left", { from: 0, to: -distance, period: Math.max(5200, distance * 150), easing: "linear" });
  return h_flex().id(key + "-clip").w_full().min_w(0).overflow_hidden()
    .on_size_change(measure("clip")).child(line);
}

/**
 * @typedef {{ glyph?: string, size?: number, primary?: boolean, disabled?: boolean, pressed?: boolean, text?: string }} ButtonOptions
 * @param {Theme} t @param {string} id @param {string} title @param {(cx: Context) => void} action @param {ButtonOptions} [opts]
 */
function button(t, id, title, action, { glyph, size = 24, primary = false, disabled = false, pressed = false, text } = {}) {
  let el = h_flex().id(id).h(size).flex_none().items_center().justify_center().rounded(primary ? size / 2 : 5)
    .text_size(12).gap(6).text_color(primary ? t.accent_foreground : t.foreground)
    .role("button").accessibility_label(title).tooltip(title);
  el = text ? el.px(8) : el.w(size);
  if (primary) el = el.bg(t.accent);
  else if (pressed) el = el.bg(t.hover);
  if (glyph) el = el.child(icon(glyph, size >= 36 ? 19 : 14));
  if (text) el = el.child(text);
  if (disabled) return el.opacity(0.4);
  return el.cursor_pointer().hover(s => primary ? s.opacity(0.85) : s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); });
}

/** @param {Mini} v @param {Theme} t */
function controls(v, t) {
  const s = v.player;
  const group = h_flex().items_center().gap(6).flex_none();
  /** @type {[string, string, string, boolean][]} */
  const items = [
    ["previous", "previous", "Previous track", !s.running],
    ["toggle", s.playing ? "pause" : "play", s.playing ? "Pause" : "Play", false],
    ["next", "next", "Next track", !s.running],
    ["like", "like", "Like / Unlike", !canLike(s)],
  ];
  const bindings = keys();
  for (const [cmd, glyph, tip, disabled] of items) {
    const key = globalChord(cmd, bindings, v.mac);
    // A click belongs to the glyph that was drawn. A delayed/duplicate Pause
    // callback must still send Pause even if the underlying model now says paused.
    let action = cmd;
    if (cmd === "toggle" && s.running && s.track) action = s.playing ? "pause" : "play";
    group.child(button(t, cmd, key ? tip + " (" + key + ")" : tip,
      cx => v.control(action, cx, cmd === "like" ? s.track.id : undefined), {
      glyph, disabled: !v.mac || disabled, pressed: v.pressed === cmd || v.desktopAction === cmd,
      size: cmd === "toggle" ? 46 : 36, primary: cmd === "toggle",
    }));
  }
  return group;
}



// Spotify closed: an inert, dimmed track keeps the row (and the panel's spacing) in place.
/** @param {Mini} v @param {Theme} t */
function volume(v, t) {
  const on = v.player.running === true;
  const level = v.dragVolume ?? v.player.volume ?? 0;
  const slider = on ? Slider.new(v.volume).w_full().child(
    SliderTrack.new(v.volume).h(20).w_full().flex().items_center().cursor_pointer().child(
      SliderIndicator.new(v.volume).relative().w_full().h(4).rounded(2).bg(t.border)
        .range_style(fill => fill.bg(t.accent).rounded(2))
        .child(SliderThumb.new(v.volume).id("volume-thumb").size(12).rounded(6).bg(t.foreground).ml(-6).mt(-4))))
    : h_flex().h(20).w_full().items_center().child(div().w_full().h(4).rounded(2).bg(t.border));
  return h_flex().gap(12).items_center().h(24).when(!on, el => el.opacity(0.4))
    .child(label("Volume", 12, t.muted))
    .child(div().flex_1().min_w(0).child(slider))
    .child(div().w(36).text_right().text_size(11).text_color(t.muted).child(on ? level + "%" : "–"));
}

/** @param {Mini} v @param {Theme} t */
function pinList(v, t) {
  const area = v_flex().flex_1().min_h(0).gap(6);
  if (v.editing) {
    const field = (/** @type {import("gpui-base").InputState} */ state) => Input.new(state).w_full().h(30).px(9).rounded(6).bg(t.background)
      .border_1().border_color(t.input).text_size(13).text_color(t.foreground);
    area.child(field(v.nameField)).child(field(v.linkField))
      .child(h_flex().gap(4).justify_end()
        .child(button(t, "cancel", "Cancel", cx => v.endEdit(cx), { text: "Cancel", disabled: v.saving }))
        .child(button(t, "save", "Save pinned playlist", cx => v.savePin(cx), { text: "Save pin", primary: true, disabled: v.saving })));
  } else {
    const list = v_flex().id("pins").w_full().flex_1().min_h(0).overflow_y_scrollbar();
    /** @type {Color[]} */
    const hues = ["#2b594b", "#61455b", "#635035", "#355269", "#564a70"];
    for (const pin of v.pins) {
      const color = hues[parseInt(pin.id.slice(-4), 36) % hues.length];
      list.child(h_flex().items_center().h(39).flex_none().gap(6)
        .child(h_flex().id("pin-" + pin.id).h_full().flex_1().min_w(0).gap(10).px(3).items_center()
          .rounded(5).cursor_pointer().hover(h => h.bg(t.hover)).tooltip("Play " + pin.name)
          .on_click((_e, cx) => v.control("play-uri", cx, "spotify:playlist:" + pin.id))
          .child(h_flex().size(29).flex_none().rounded(4).bg(color).text_color("#ffffff").items_center().justify_center().child(icon("playlist", 16)))
          .child(label(pin.name, 13, t.foreground).font_medium()))
        .child(button(t, "remove-" + pin.id, "Unpin " + pin.name, cx => v.updatePins(cx, pins => pins.filter(p => p.id !== pin.id)),
          { text: "−", disabled: v.saving })));
    }
    if (!v.pins.length) list.child(label("Pin a playlist with its Spotify share link.", 12, t.muted));
    area.child(list);
  }
  if (v.pinError) area.child(div().text_size(12).text_color(t.blocked).child(v.pinError));
  return area;
}

/** @param {number | undefined} seconds */
function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

/** @param {boolean} playing @param {Color} restingColor @param {Color} activeColor */
function playingMark(playing, restingColor, activeColor) {
  const bars = h_flex().flex_none().gap(2).h(13).items_end();
  for (const [i, height] of [7, 12, 9].entries()) {
    bars.child(div().id("beat-" + i).w(2).h(height).rounded(1).bg(playing ? activeColor : restingColor)
      .when(playing, el => el.loop("height", { from: 3, to: height, period: 700 + i * 190 })));
  }
  return bars;
}

/** @param {Mini} v @param {Theme} t */
export function panel(v, t) {
  const s = v.player, track = s.track;
  const title = track?.title || "Spotify Mini";
  const subtitle = track?.artist || s.error || (s.running === false ? "Press play to resume" : "");
  const root = v_flex().id("spotify-panel").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
    .border_t(1).border_color(t.border)
    .on_hover((hovered, cx) => { v.hovered = hovered; cx.notify(); });
  // svg() draws the one-color logo as a vector in the text color; image() rasterized it.
  const head = h_flex().h(46).flex_none().px(17).gap(10).items_center().bg(t.chrome).text_color(t.foreground)
    .child(div().id("open-spotify").flex_none().cursor_pointer().hover(h => h.opacity(0.8))
      .role("button").accessibility_label("Open Spotify").tooltip("Open Spotify")
      .on_click((_e, cx) => v.openUri(null, cx))
      .child(svg("mods/spotify-mini/spotify-logo.svg").w(84).h(23)))
    .child(div().flex_1()).child(playingMark(s.playing, t.dim, t.accent));
  const info = v_flex().flex_1().min_w(0).gap(5)
    .child(marquee(v, "player-title", title, 22, t.foreground, { bold: true }));
  if (subtitle) info.child(track ? marquee(v, "player-artist", subtitle, 14, t.muted) :
    div().text_size(12).text_color(t.muted).child(subtitle));
  if (track?.album && track.album !== title) info.child(label(track.album, 11, t.dim).tooltip(track.album));
  const sleeve = v.cover ? image(v.cover) : image("mods/spotify-mini/record.svg");
  const hero = v_flex().flex_none().px(18).py(12).gap(10).bg(t.surface)
    .child(h_flex().gap(17).items_center().child(sleeve.size(88).flex_none().rounded(4)).child(info));
  // No track: a dimmed empty bar keeps the panel's height stable.
  const timed = track?.duration > 0;
  const position = timed ? v.position() : 0;
  const fraction = timed ? Math.max(0, position / track.duration) : 0;
  hero.child(h_flex().gap(8).items_center().h(13).when(!timed, el => el.opacity(0.4))
    .child(label(clock(position), 10, t.muted))
    .child(div().flex_1().min_w(0).h(3).rounded(2).bg(t.border)
      .child(div().w(`${fraction * 100}%`).h_full().rounded(2).bg(t.accent)))
    .child(label(clock(track?.duration), 10, t.muted)));
  const deck = h_flex().h(62).flex_none().px(18).gap(16).items_center().bg(t.background)
    .justify_center().child(controls(v, t));
  root.child(head).child(hero).child(deck);
  // The sidebar is too narrow for controls and volume side by side.
  root.child(h_flex().h(30).flex_none().px(18).pb(8).bg(t.background).child(div().flex_1().min_w(0).child(volume(v, t))));
  return root
    // Folded, the pins header sits centered in whatever height the block leaves it.
    .child(v_flex().flex_1().min_h(0).px(18).py(6).gap(6).when(!v.pinsOpen, el => el.justify_center())
      .child(h_flex().h(28).items_center().justify_between()
        .child(h_flex().id("pins-toggle").gap(6).items_center().cursor_pointer().on_click((_e, cx) => v.togglePins(cx))
          .child(label(v.pinsOpen ? "▾" : "▸", 12, t.muted)).child(label("Pinned playlists", 14, t.foreground).font_semibold()))
        .when(v.pinsOpen && !v.editing, el => el.child(button(t, "new-pin", "Pin a playlist", cx => v.editPin(cx), { text: "+ Pin" }))))
      .when(v.pinsOpen, el => el.child(pinList(v, t))));
}
