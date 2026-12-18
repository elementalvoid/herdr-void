// The device picker: the same mod opened as a popup with props { view: "devices" }.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, props, setShared } from "herdr";
import { NUDGE_KEY, api } from "./web.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ id: string, name: string, type: string, is_active: boolean, is_restricted: boolean, volume_percent: number | null }} ApiDevice */

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

// Spotify names the desktop app's device after the Mac. Read once, shared by every copy.
/** @type {Set<string> | null} */
let computerNames = null;
export async function loadComputerNames() {
  if (computerNames) return;
  const names = new Set();
  for (const [cmd, args] of /** @type {[string, string[]][]} */ ([["scutil", ["--get", "ComputerName"]], ["scutil", ["--get", "LocalHostName"]], ["hostname", ["-s"]]])) {
    try {
      const r = await exec(cmd, args, { timeout: 3000 });
      if (r.code === 0 && r.stdout.trim()) names.add(r.stdout.trim().toLowerCase());
    } catch { /* Fewer names to match. */ }
  }
  computerNames = names;
}

/** @param {{ name: string, type: string }} d */
export const isThisComputer = d => d.type === "Computer" && Boolean(computerNames?.has(d.name.toLowerCase()));
/** @param {{ name: string, type: string }} d */
export const deviceName = d => isThisComputer(d) ? "This computer" : d.name;

/** The icon for a device type. @param {string} type */
export function deviceIcon(type) {
  if (type === "Computer") return "computer";
  if (type === "Smartphone" || type === "Tablet") return "phone";
  return "speaker";
}

/** @param {Context} cx */
export function devicesState(cx) {
  const s = {
    /** @type {ApiDevice[] | null} null while loading. */
    list: null,
    error: "",
    /** @type {string | null} The device being switched to. */
    moving: null,
  };
  cx.spawn(async cx => {
    await loadComputerNames();
    try {
      s.list = (await api(cx, "GET", "/me/player/devices"))?.devices ?? [];
      // A restricted device playing now (a Sonos picked in the Spotify app) is missing from the list; show it anyway.
      const now = props()?.current;
      if (now?.restricted && !s.list.some(d => d.is_active))
        s.list.unshift({ id: "", name: now.name, type: now.type, is_active: true, is_restricted: true, volume_percent: null });
    }
    catch (e) { s.error = message(e); s.list = []; }
    cx.notify();
  });
  return s;
}

/** @param {ReturnType<typeof devicesState>} s @param {ApiDevice} d @param {Context} cx */
function pick(s, d, cx) {
  if (d.is_active) { closeOverlay(props().overlay); return; }
  if (s.moving || d.is_restricted) return;
  s.moving = d.id;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      // Without `play`, the new device keeps the current play/pause state.
      await api(cx, "PUT", "/me/player", { body: { device_ids: [d.id] } });
      setShared(NUDGE_KEY, Date.now());
      closeOverlay(props().overlay);
    } catch (e) { s.error = message(e); }
    finally { s.moving = null; cx.notify(); }
  });
}

/** @param {ReturnType<typeof devicesState>} s @param {Theme} t @param {Context} _cx */
export function devicesView(s, t, _cx) {
  const root = v_flex().id("spotify-devices").size_full().min_h(0).p(6).gap(2).bg(t.popover).text_color(t.foreground)
    .child(div().px(8).py(4).text_size(11).text_color(t.muted).child("Play on"));
  if (s.list === null) return root.child(div().px(8).text_size(12).text_color(t.muted).child("Looking for devices…"));
  const list = v_flex().id("devices").flex_1().min_h(0).overflow_y_scrollbar();
  for (const d of s.list) {
    list.child(h_flex().id(`device-${d.id}`).h(32).flex_none().px(8).gap(10).items_center().rounded(6)
      .when(!d.is_restricted, el => el.cursor_pointer().hover(h => h.bg(t.hover)).on_click((_e, cx) => pick(s, d, cx)))
      .when(d.is_restricted, el => el.opacity(0.5).tooltip("Spotify doesn't let apps control this device. Use the Spotify app."))
      .child(svg(`mods/spotify-sidebar/${deviceIcon(d.type)}.svg`).size(14).flex_none().text_color(d.is_active ? t.accent : t.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(d.is_active ? t.accent : t.foreground).child(deviceName(d)))
      .child(div().text_size(11).text_color(t.dim).child(s.moving === d.id ? "…" : d.type)));
  }
  // The Web API lists only Spotify Connect devices that are online now: a phone with Spotify asleep,
  // AirPlay, Chromecast and Bluetooth speakers don't appear (the desktop app finds those itself).
  list.child(div().px(8).pt(6).text_size(11).text_color(t.dim)
    .child(s.list.length ? "Missing one? Open Spotify on it first." : "No devices online. Open Spotify on a phone, speaker or computer."));
  root.child(list);
  if (s.error) root.child(div().px(8).py(4).text_size(12).text_color(t.blocked).child(s.error));
  return root;
}
