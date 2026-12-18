import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, Slider, SliderTrack, SliderIndicator, SliderThumb } from "gpui-base";

import { keys, settings } from "herdr";
import { scrollDistance } from "./display.js";
import { formatShortcut } from "./shortcut.js";
import { openSettings } from "./settings.js";
import { deviceIcon, deviceName } from "./devices.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("./main.js").default} Mini */
/** @typedef {Record<string, Color>} Theme Herdr's theme colors, all #rrggbb. */
/** @typedef {import("./spotify").Player} Player */

/** The terminal font (JetBrains Mono unless the layout or settings pick another). */
const mono = () => String(settings()?.font_family || "JetBrains Mono");
/** @param {string} name @param {number} size */
const icon = (name, size) => svg("mods/spotify-sidebar/" + name + ".svg").size(size).flex_none();
/** @param {string} text @param {number} size @param {Color} color */
const label = (text, size, color) => div().min_w(0).truncate().text_size(size).text_color(color).child(text);
// A key as Herdr's own labels write it ("ctrl-cmd-p": "⌃⌘P"). `mac` is the view's: the local OS.
/** @param {string} command @param {ReturnType<typeof keys>} bindings @param {boolean} mac */
function globalChord(command, bindings, mac) {
  const key = bindings.find(binding => binding.section === "global" && binding.action === "spotify-sidebar." + command);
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

// Spotify's green marks shuffle/repeat as on, over the art whatever the theme.
const ON = "#1ed760";

/** @param {Mini} v @param {Theme} t */
function controls(v, t) {
  const s = v.player;
  const bindings = keys();
  // A restricted device (Sonos) rejects every command from apps.
  const off = !v.mac || !s.running || Boolean(s.device?.restricted);
  /** @param {string} cmd @param {string} glyph @param {string} tip @param {{ size?: number, disabled?: boolean, on?: boolean }} [opts] */
  const control = (cmd, glyph, tip, { size = 36, disabled = off, on = false } = {}) => {
    const key = globalChord(cmd, bindings, v.mac);
    // A click belongs to the glyph that was drawn, even if a poll changed the model since.
    let action = cmd;
    if (cmd === "toggle") action = s.running && s.playing ? "pause" : "play";
    return button(on ? { ...t, foreground: ON } : t, cmd, key ? `${tip} (${key})` : tip, cx => v.control(action, cx), {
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
  const on = v.player.running === true && !v.player.device?.restricted;
  const level = v.dragVolume ?? v.player.volume ?? 0;
  const slider = on ? Slider.new(v.volume).w_full().child(
    SliderTrack.new(v.volume).h(16).w_full().flex().items_center().cursor_pointer().child(
      SliderIndicator.new(v.volume).relative().w_full().h(3).rounded(2).bg(t.border)
        .range_style(fill => fill.bg(t.muted).rounded(2))
        .child(SliderThumb.new(v.volume).id("volume-thumb").size(10).rounded(5).bg(t.muted).ml(-5).mt(-4))))
    : h_flex().h(16).w_full().items_center().child(div().w_full().h(3).rounded(2).bg(t.border));
  return h_flex().id("volume").gap(10).items_center().h(20).when(!on, el => el.opacity(0.4))
    .tooltip(on ? "Volume " + level + "%" : "Volume")
    .child(div().text_color(t.muted).child(icon("volume", 13)))
    .child(div().flex_1().min_w(0).child(slider));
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

// Controls drawn over the art: white on a dark scrim, whatever the theme.
/** @param {Theme} t @returns {Theme} */
const overArt = t => ({ ...t, foreground: "#ffffff", hover: "#ffffff26", accent: "#ffffff", accent_foreground: "#000000" });

/** @param {Mini} v @param {Theme} t */
function device(v, t) {
  const d = v.player.device;
  const text = d ? deviceName(d) : (v.player.signin ? "Not signed in" : "No active device");
  const tip = d?.restricted ? `Spotify doesn't let apps control ${d.name}. Use the Spotify app, or pick another device.` : "Choose where Spotify plays";
  return h_flex().id("device").h(20).flex_none().gap(6).items_center().text_color(t.muted).cursor_pointer()
    .hover(h => h.text_color(t.foreground)).tooltip(tip)
    .on_click(() => v.player.signin ? openSettings() : v.openDevices())
    .child(icon(deviceIcon(d?.type ?? "Computer"), 13)).child(label(text, 12, t.muted))
    .when(Boolean(d?.restricted), el => el.child(label("· view only", 11, t.dim)))
    .child(label("⌄", 11, t.dim));
}

/** @param {Mini} v @param {Theme} t */
export function panel(v, t) {
  const s = v.player, track = s.track;
  const title = track?.title || "Spotify";
  const subtitle = track?.artist || s.error || (s.running === false ? "Press play to resume" : "");
  // No track: the status (error, "Press play to resume") stands alone.
  const line = track ? [title, subtitle].filter(Boolean).join(" — ") : subtitle || title;
  const root = v_flex().id("spotify-panel").size_full().min_h(0).px(10).pt(10).gap(8).bg(t.chrome).text_color(t.foreground)
    .on_size_change((size, cx) => v.resized(size, cx))
    .on_hover((hovered, cx) => { v.hovered = hovered; cx.notify(); });
  // Full-width square art; clicking it opens Spotify (or settings, signed out). Controls show over it on hover.
  const sleeve = v.cover ? image(v.cover) : image("mods/spotify-sidebar/record.svg");
  const showControls = v.coverHovered || v.pressed != null;
  const c = controls(v, overArt(t));
  const art = div().id("cover").relative().w_full().h(v.coverSize()).flex_none().rounded(6).overflow_hidden()
    // No tooltip when signed in: it would pop up as the pointer leaves a control over the art.
    .cursor_pointer().when(Boolean(s.signin), el => el.tooltip("Sign in to Spotify"))
    .on_hover((hovered, cx) => { v.coverHovered = hovered; cx.notify(); })
    .on_click((_e, cx) => s.signin ? openSettings() : v.openUri(null, cx))
    .child(sleeve.size_full())
    .when(showControls && !s.signin, el => el.child(h_flex().absolute().top(0).left(0).size_full().bg("#0000008c")
      .items_center().justify_center().child(c.group)
      .child(div().absolute().top(6).right(6).child(c.like))
      .child(div().absolute().bottom(6).left(6).child(c.shuffle))
      .child(div().absolute().bottom(6).right(6).child(c.repeat))));
  // No track: a dimmed empty bar keeps the panel's height stable.
  const timed = track?.duration > 0;
  const position = timed ? v.position() : 0;
  const fraction = timed ? Math.max(0, position / track.duration) : 0;
  // A 12px hit area around the 3px bar; a click seeks to that point.
  const bar = div().id("seek").w_full().h(12).flex().items_center().when(timed && s.running, el => el.cursor_pointer()
    .on_mouse_down("left", (e, cx) => {
      if (!e.local_position || !e.bounds?.width) return;
      v.control("seek", cx, Math.min(1, Math.max(0, e.local_position.x / e.bounds.width)) * track.duration);
    }))
    .child(div().w_full().h(3).rounded(2).bg(t.border).when(!timed, el => el.opacity(0.4))
      .child(div().w(`${fraction * 100}%`).h_full().rounded(2).bg(t.accent)));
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
  root.child(art).child(info).child(volume(v, t)).child(device(v, t));
  return root
    .child(v_flex().flex_1().min_h(0).gap(6).when(!v.pinsOpen, el => el.justify_center())
      .child(h_flex().h(22).flex_none().items_center().justify_between()
        .child(h_flex().id("pins-toggle").gap(6).items_center().cursor_pointer().on_click((_e, cx) => v.togglePins(cx))
          .child(label(v.pinsOpen ? "▾" : "▸", 11, t.muted)).child(label("Pinned playlists", 12, t.muted)))
        .child(h_flex().gap(2).items_center()
          .when(v.pinsOpen && !v.editing, el => el.child(button(t, "new-pin", "Pin a playlist", cx => v.editPin(cx), { text: "+ Pin" })))
          .child(button(t, "settings", "Spotify settings", () => openSettings(), { glyph: "settings", size: 22 }))))
      .when(v.pinsOpen, el => el.child(pinList(v, t))));
}
