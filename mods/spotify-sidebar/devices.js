// The device picker: the same mod opened as a popup with props { view: "devices" }.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, props, run, setShared } from "herdr";
import { api } from "./web.js";
import { lanDevices, scanLan } from "./connect.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */
/** @typedef {{ id: string, name: string, type: string, is_active: boolean, is_restricted: boolean, volume_percent: number | null }} ApiDevice */

/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);
// The row for this Mac while the desktop app is closed (it only shows up once Spotify runs).
const LAUNCH = "launch";
/** shared() key: the LAN device the picker asks the panel to connect, `{ name, at }`. */
export const CONNECT_KEY = "spotify-sidebar.connect";

// Spotify names the desktop app's device after the Mac. Read once, shared by every copy.
/** @type {Set<string> | null} */
let computerNames = null;
export async function loadComputerNames() {
  if (computerNames) { return; }
  const names = new Set();
  for (const [cmd, args] of /** @type {[string, string[]][]} */ ([["scutil", ["--get", "ComputerName"]], ["scutil", ["--get", "LocalHostName"]], ["hostname", ["-s"]]])) {
    try {
      const r = await exec(cmd, args, { timeout: 3000 });
      if (r.code === 0 && r.stdout.trim()) { names.add(r.stdout.trim().toLowerCase()); }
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
  if (type === "Computer") { return "computer"; }
  if (type === "Smartphone" || type === "Tablet") { return "phone"; }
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
    /** Spotify Connect devices on the LAN: the last scan at once, then this one's. */
    lan: lanDevices() ?? [],
    scanning: true,
  };
  cx.spawn(async cx => {
    try { s.lan = await scanLan(); } catch { /* Keep the last scan. */ }
    s.scanning = false;
    cx.notify();
  });
  cx.spawn(async cx => {
    await loadComputerNames();
    try {
      s.list = (await api(cx, "GET", "/me/player/devices"))?.devices ?? [];
      // A restricted device playing now (a Sonos picked in the Spotify app) is missing from the list; show it anyway.
      const now = props()?.current;
      if (now?.restricted && !s.list.some(d => d.is_active)) {
        s.list.unshift({ id: "", name: now.name, type: now.type, is_active: true, is_restricted: true, volume_percent: null });
      }
      if (!s.list.some(isThisComputer)) {
        s.list.push({ id: LAUNCH, name: "This computer", type: "Computer", is_active: false, is_restricted: false, volume_percent: null });
      }
    }
    catch (e) { s.error = message(e); s.list = []; }
    cx.notify();
  });
  return s;
}

/**
 * Moves playback to a device (keeping play/pause) and waits until Spotify reports it there. A device
 * that only just came online answers 204 but drops the move (tested: about 4 s after it's listed), so
 * it's sent again every second, for up to 15 s.
 * @param {Context} cx @param {string} id
 */
export async function transfer(cx, id) {
  for (let i = 0; i < 15; i++) {
    await api(cx, "PUT", "/me/player", { body: { device_ids: [id] } });
    await cx.sleep(1000);
    if ((await api(cx, "GET", "/me/player"))?.device?.id === id) { return; }
  }
  throw new Error("Spotify didn't move playback to this device. Try again.");
}

/** @param {ReturnType<typeof devicesState>} s @param {ApiDevice} d @param {Context} cx */
function pick(s, d, cx) {
  if (d.is_active) { closeOverlay(props().overlay); return; }
  if (s.moving) { return; }
  // Starting the app takes a while and closes this popup (Spotify takes the front): the panel does it.
  if (d.id === LAUNCH) { run("spotify-sidebar.this-computer"); closeOverlay(props().overlay); return; }
  s.moving = d.id;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      await transfer(cx, d.id);
      run("spotify-sidebar.refresh");
      closeOverlay(props().overlay);
    } catch (e) { s.error = message(e); }
    finally { s.moving = null; cx.notify(); }
  });
}

/**
 * A LAN device that isn't on the account: only the Spotify app can log it in, so the panel picks it
 * in the app's device menu (connectViaApp). That can start the app, which would close this popup.
 * @param {import("./player.js").LanDevice} d
 */
function pickLan(d) {
  setShared(CONNECT_KEY, { name: d.name, at: Date.now() });
  run("spotify-sidebar.connect");
  closeOverlay(props().overlay);
}

/**
 * The "On this network" rows: LAN devices Spotify's list doesn't have, with a spinner while scanning.
 * @param {ReturnType<typeof devicesState>} s @param {Theme} t @param {import("gpui-kit").NativeElement} list
 */
function lanSection(s, t, list) {
  const listed = new Set(s.list?.map(d => d.name.toLowerCase()));
  const lan = s.lan.filter(d => !listed.has(d.name.toLowerCase()));
  if (!lan.length && !s.scanning) { return false; }
  list.child(h_flex().px(8).pt(8).pb(2).gap(6).items_center().text_size(11).text_color(t.muted).child("On this network")
    .child(div().text_color(t.dim).child("via the Spotify app"))
    .when(s.scanning, el => el.child(svg("mods/spotify-sidebar/spinner.svg").size(10).text_color(t.working).spin(900))));
  for (const d of lan) {
    list.child(h_flex().id(`lan-${d.id}`).h(32).flex_none().px(8).gap(10).items_center().rounded(6)
      .cursor_pointer().hover(h => h.bg(t.hover)).on_click(() => pickLan(d))
      .tooltip(`${d.model}. Connects through the Spotify app's device menu (opened hidden).`)
      .child(svg(`mods/spotify-sidebar/${deviceIcon(d.type)}.svg`).size(14).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(d.name))
      .child(div().max_w(110).truncate().text_size(11).text_color(t.dim).child(d.model)));
  }
  return lan.length > 0;
}

/** @param {ReturnType<typeof devicesState>} s @param {Theme} t @param {Context} _cx */
export function devicesView(s, t, _cx) {
  const root = v_flex().id("spotify-devices").size_full().min_h(0).p(6).gap(2).bg(t.popover).text_color(t.foreground)
    .child(div().px(8).py(4).text_size(11).text_color(t.muted).child("Play on"));
  if (s.list === null) { return root.child(div().px(8).text_size(12).text_color(t.muted).child("Looking for devices…")); }
  const list = v_flex().id("devices").flex_1().min_h(0).overflow_y_scrollbar();
  for (const d of s.list) {
    list.child(h_flex().id(`device-${d.id}`).h(32).flex_none().px(8).gap(10).items_center().rounded(6)
      .cursor_pointer().hover(h => h.bg(t.hover)).on_click((_e, cx) => pick(s, d, cx))
      .child(svg(`mods/spotify-sidebar/${deviceIcon(d.type)}.svg`).size(14).flex_none().text_color(d.is_active ? t.accent : t.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(d.is_active ? t.accent : t.foreground).child(deviceName(d)))
      .child(s.moving === d.id
        ? svg("mods/spotify-sidebar/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)
        : div().text_size(11).text_color(t.dim).child(d.type)));
  }
  // The Web API lists only devices on the account and online now; Spotify Connect devices on the LAN
  // follow. AirPlay, Chromecast and Bluetooth speakers appear in neither (the desktop app finds those).
  if (!lanSection(s, t, list)) {
    list.child(div().px(8).pt(6).text_size(11).text_color(t.dim)
      .child(s.list.length ? "Missing one? Open Spotify on it first." : "No devices online. Open Spotify on a phone, speaker or computer."));
  }
  root.child(list);
  if (s.error) { root.child(div().px(8).py(4).text_size(12).text_color(t.blocked).child(s.error)); }
  return root;
}
