import { View } from "gpui-kit";
import { InputState, SliderState } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, openOverlay, props, readTextFile, run, settings, shared, theme, window, writeTextFile } from "herdr";
import * as fs from "fs/promises";
// ast-grep-ignore: enforce-node-protocol-js -- this runtime resolves only the bare "os" ("node:os" fails to load).
import { platform } from "os";
import { pinPlaylist, readPins } from "./pins.js";
import { coverAsset } from "./display.js";
import { panel } from "./views.js";
import { openSettings, settingsState, settingsView } from "./settings.js";
import { devicesState, devicesView, loadComputerNames } from "./devices.js";
import { AUTH_KEY, NUDGE_KEY, api } from "./web.js";
import { nextRepeat, pickDevice, playlistOf, toPlayer } from "./player.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./views.js").Theme} Theme */
/** @typedef {import("./spotify").Player} Player */
/** @typedef {import("./spotify").Pin} Pin */

const MOD = "spotify-sidebar";
const directory = () => appHome() + "/data/" + MOD;
const pinFile = () => directory() + "/playlists.json";
/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);
const transportKeys = ["toggle", "play", "pause", "previous", "next", "louder", "quieter", "like", "shuffle", "repeat"];

// Album art: the API gives an i.scdn.co URL, but fetch() here reads text only, so curl saves the image.
// Only the current cover is kept (Spotify's terms: cache content only as strictly necessary).
/** @param {string} url @param {string} file */
async function downloadCover(url, file) {
  const r = await exec("curl", ["-fsSL", "--max-time", "15", "-o", file, url], { timeout: 20000 });
  if (r.code !== 0) throw new Error("Artwork unavailable.");
  const dir = file.slice(0, file.lastIndexOf("/"));
  for (const name of await fs.readdir(dir))
    if (/^[a-f0-9]{40}\.jpg$/.test(name) && dir + "/" + name !== file) await fs.unlink(dir + "/" + name);
}

/**
 * Runs one AppleScript command in the Spotify desktop app. The Web API can't control a restricted
 * device (Sonos answers 403 "Restricted device"), but the desktop app controlling it can.
 * @param {string} command e.g. "pause", "set sound volume to 40"
 */
async function desktop(command) {
  const r = await exec("osascript", ["-e", 'if application "Spotify" is not running then return "closed"',
    "-e", `tell application "Spotify" to ${command}`], { timeout: 30000 });
  if (r.code !== 0) throw new Error(/-1743/.test(r.stderr) ? "Allow Herdr to control Spotify in Privacy & Security → Automation."
    : r.stderr.trim() || "The Spotify app did not answer.");
  if (r.stdout.trim() === "closed") throw new Error("Open the Spotify app: it's what controls this device.");
}

/** @param {unknown} e */
const isKind = (e, /** @type {string} */ kind) => /** @type {{ kind?: string }} */ (e)?.kind === kind;

export default class SpotifySidebar extends View {
  /** @param {unknown} _p @param {Context} cx */
  init(_p, cx) {
    // Opened as a dialog or popup: none of the player's state or polling.
    const view = props()?.view;
    if (view === "settings") { this.settings = settingsState(cx); return; }
    if (view === "devices") { this.devices = devicesState(cx); return; }
    // block: the layout block id the docked player resizes to fit.
    /** @type {string | undefined} */
    this.dock = (/** @type {{ block?: string } | null} */ (props()) ?? {}).block;
    const localOS = platform();
    this.mac = localOS === "darwin" || localOS === "macos";
    /** @type {Player} */
    this.player = {};
    this.revision = 0;
    /** @type {import("./spotify").Request[]} */
    this.requests = [];
    this.sending = false;
    /** @type {string | null} The control drawn pressed while its command sends. */
    this.pressed = null;
    /** @type {Map<string, boolean | null>} Saved-in-library per track URI; null while asking. */
    this.liked = new Map();
    /** @type {Map<string, string>} Names of playlists playback started from, by URI. */
    this.contexts = new Map();
    /** @type {string | undefined} The AUTH_KEY/NUDGE_KEY values last refreshed for. */
    this.nudged = undefined;
    /** @type {Pin[]} */
    this.pins = [];
    this.pinError = "";
    this.pinsOpen = false;
    this.editing = false;
    this.saving = false;
    /** @type {InputState | null} */
    this.nameField = null;
    /** @type {InputState | null} */
    this.linkField = null;
    /** @type {string | null} The asset path drawn as the sleeve. */
    this.cover = null;
    /** @type {string | null} */
    this.coverRequest = null;
    this.coverRetry = 0;
    this.hovered = false;
    this.coverHovered = false;
    /** @type {number} The panel's width in px at zoom 1; the art is a full-width square. */
    this.width = 0;
    /** @type {Map<string, import("./spotify").Marquee>} */
    this.marquees = new Map();
    /** @type {number | null} */
    this.dragVolume = null;
    /** @type {import("./spotify").Clock | null} The panel's own playback clock. */
    this.clock = null;
    this.volume = SliderState.new({ min: 0, max: 100, step: 1, value: 0 });
    this.volume.on("change", (v, cx) => { this.dragVolume = Number(v); cx.notify(); });
    this.volume.on("release", (v, cx) => { this.dragVolume = null; this.control("volume", cx, Number(v)); });
    if (checking()) return;
    cx.spawn(async cx => {
      try { this.pins = readPins(await readTextFile(pinFile())); }
      catch (e) { this.pinError = message(e); }
      cx.notify();
    });
    if (!this.mac) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "settings") openSettings();
        else if (transportKeys.includes(command)) this.control(command, cx);
      }
    });
    cx.spawn(async cx => {
      await loadComputerNames();
      await this.refresh(cx);
      for (;;) {
        await cx.sleep(this.pollDelay());
        if (window()?.visible !== false) await this.refresh(cx);
      }
    });
    // Redraw just after the displayed second rolls over, so the time advances by exactly one.
    cx.spawn(async cx => {
      for (;;) {
        if (!this.clock?.playing || window()?.visible === false) { await cx.sleep(1000); continue; }
        await cx.sleep(Math.ceil((1 - this.position() % 1) * 1000) + 20);
        cx.notify();
      }
    });
  }

  /**
   * Milliseconds to the next poll. The Web API has no push events, so the panel polls, and wakes
   * just after the playing track should end, so the next one shows at once rather than at the next poll.
   */
  pollDelay() {
    if (this.player.signin) return 30000;
    if (this.player.error) return 10000;
    const left = this.clock?.playing ? (this.clock.duration - this.position()) * 1000 : Infinity;
    return Math.min(5000, Math.max(0, left) + 600);
  }

  /** The playing track's position in seconds, from the panel's clock. */
  position() {
    const c = this.clock;
    if (!c) return 0;
    return Math.min(c.duration, c.position + (c.playing ? (Date.now() - c.at) / 1000 : 0));
  }

  /**
   * Re-anchors the clock only when Spotify really moved (a seek, another track, play/pause).
   * Polls report the position a few hundred ms early or late; following each one makes the time stall and jump.
   * @param {Player} player @param {number} at When `player` was read.
   */
  syncClock(player, at) {
    const t = player.track, playing = Boolean(player.playing);
    if (!t?.duration) { this.clock = null; return; }
    const c = this.clock;
    const reported = t.position ?? 0;
    if (c && c.id === t.id && c.playing === playing && Math.abs(this.position() - (reported + (playing ? (Date.now() - at) / 1000 : 0))) <= 1.5) return;
    this.clock = { id: t.id, duration: t.duration, position: reported, at, playing };
  }

  /** @param {Context} cx */
  async refresh(cx) {
    const revision = this.revision;
    const started = Date.now();
    /** @type {Player} */
    let state;
    try { state = toPlayer(await api(cx, "GET", "/me/player", { query: { additional_types: "episode" } })); }
    catch (e) { state = { error: message(e), signin: isKind(e, "signin") }; }
    // A press while this was in flight wins over what Spotify said before it.
    if (this.sending || revision !== this.revision) return;
    const observed = Math.round((started + Date.now()) / 2);
    // Keep showing the last track through a transient error.
    if (state.error && !state.signin && this.player.track) state = { ...this.player, error: state.error };
    this.player = { ...state, observed };
    this.syncClock(this.player, observed);
    if (this.dragVolume == null) this.volume.set_value(state.volume ?? 0);
    this.loadCover(cx, state.track?.art);
    this.loadLiked(cx, state.track?.id);
    this.loadContext(cx, state.context);
    cx.notify();
  }

  /** @param {Context} cx @param {string | undefined} url */
  loadCover(cx, url) {
    const path = coverAsset(url);
    if (path === this.coverRequest && (this.cover || Date.now() < this.coverRetry)) return;
    this.coverRequest = path;
    this.cover = null;
    if (!path) return;
    this.coverRetry = Date.now() + 60000;
    cx.spawn(async cx => {
      const file = appHome() + "/" + path;
      try {
        if (!await fs.exists(file)) {
          await fs.mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
          await downloadCover(url, file);
        }
        if (await fs.exists(file) && this.coverRequest === path) {
          this.cover = path;
          cx.notify();
        }
      } catch { /* Keep the record sleeve while the art is unavailable. */ }
    });
  }

  // Asked once per track; the heart and Like/Unlike presses keep it current after that.
  /** @param {Context} cx @param {string | undefined} uri */
  loadLiked(cx, uri) {
    if (!uri || this.liked.has(uri) || !/^spotify:(track|episode):/.test(uri)) return;
    this.liked.set(uri, null);
    cx.spawn(async cx => {
      try { this.liked.set(uri, Boolean((await api(cx, "GET", "/me/library/contains", { query: { uris: uri } }))?.[0])); }
      catch { this.liked.delete(uri); }
      cx.notify();
    });
  }

  /** @param {Context} cx @param {string | undefined} uri */
  loadContext(cx, uri) {
    const id = playlistOf(uri);
    if (!id || this.contexts.has(uri)) return;
    this.contexts.set(uri, "");
    cx.spawn(async cx => {
      try { this.contexts.set(uri, (await api(cx, "GET", "/playlists/" + id, { query: { fields: "name" } }))?.name ?? ""); }
      catch { /* Liked Songs and other private collections have no readable name: show none. */ }
      cx.notify();
    });
  }

  /** What playback started from, for the line under the track: a playlist's name or the album. */
  contextName() {
    const s = this.player, uri = s.context;
    if (!uri) return "";
    if (uri.startsWith("spotify:album:")) return s.track?.album ?? "";
    return this.contexts.get(uri) ?? "";
  }

  /**
   * Queues a Web API command. `value`: the volume level, seek seconds, playlist URI or device id.
   * @param {string} command @param {Context} cx @param {string | number} [value]
   */
  control(command, cx, value) {
    if (!this.mac) return;
    const s = this.player;
    if (s.signin) { openSettings(); return; }
    if (command === "louder" || command === "quieter") {
      // Snap to even levels, so every press moves exactly 2% even from an odd level.
      const base = 2 * Math.round((s.volume ?? 0) / 2);
      value = Math.max(0, Math.min(100, base + (command === "louder" ? 2 : -2)));
      command = "volume";
    }
    if (command === "toggle") command = s.running && s.playing ? "pause" : "play";
    // These need a device that's already playing something.
    if (["previous", "next", "volume", "seek", "shuffle", "repeat", "pause"].includes(command) && !s.running) return;
    if (command === "volume" && s.device && !s.device.supportsVolume) return;
    /** @type {(cx: Context) => Promise<unknown>} */
    let send;
    /** @type {string | null} The same command for the desktop app, used while a restricted device plays. */
    let script = null;
    const restricted = Boolean(s.device?.restricted);
    let button = command;
    switch (command) {
      case "play":
      case "play-uri": {
        const body = command === "play-uri" ? { context_uri: String(value) } : undefined;
        button = command === "play" ? "toggle" : command;
        send = cx => this.play(cx, body);
        script = body ? `play track "${body.context_uri.replace(/"/g, "")}"` : "play";
        this.optimistic({ playing: true });
        break;
      }
      case "pause":
        button = "toggle";
        send = cx => api(cx, "PUT", "/me/player/pause");
        script = "pause";
        this.optimistic({ playing: false });
        break;
      case "next":
      case "previous":
        send = cx => api(cx, "POST", "/me/player/" + command);
        script = command + " track";
        break;
      case "volume": {
        const level = Math.round(Number(value));
        send = cx => api(cx, "PUT", "/me/player/volume", { query: { volume_percent: String(level) } });
        script = `set sound volume to ${level}`;
        this.player = { ...s, volume: level };
        this.volume.set_value(level);
        break;
      }
      case "seek": {
        const seconds = Math.max(0, Number(value));
        send = cx => api(cx, "PUT", "/me/player/seek", { query: { position_ms: String(Math.round(seconds * 1000)) } });
        script = `set player position to ${seconds.toFixed(1)}`;
        if (this.clock) this.clock = { ...this.clock, position: seconds, at: Date.now() };
        break;
      }
      case "shuffle": {
        const on = !s.shuffle;
        send = cx => api(cx, "PUT", "/me/player/shuffle", { query: { state: String(on) } });
        script = `set shuffling to ${on}`;
        this.player = { ...s, shuffle: on };
        break;
      }
      case "repeat": {
        // The desktop app's repeat is on/off only, so a restricted device skips "this track".
        let mode = nextRepeat(s.repeat);
        if (restricted && mode === "track") mode = "off";
        send = cx => api(cx, "PUT", "/me/player/repeat", { query: { state: mode } });
        script = `set repeating to ${mode !== "off"}`;
        this.player = { ...s, repeat: mode };
        break;
      }
      case "like": {
        const uri = s.track?.id;
        const liked = uri ? this.liked.get(uri) : null;
        if (!uri || liked == null) return;
        send = cx => api(cx, liked ? "DELETE" : "PUT", "/me/library", { query: { uris: uri } });
        this.liked.set(uri, !liked);
        break;
      }
      case "device":
        send = cx => api(cx, "PUT", "/me/player", { body: { device_ids: [String(value)] } });
        break;
      default: return;
    }
    if (restricted && script) {
      const command = script;
      send = () => desktop(command);
    }
    this.revision++;
    // Slider releases and repeated volume keys replace an unsent level; every other press keeps its place.
    if (command === "volume" && this.requests.at(-1)?.command === "volume") this.requests.pop();
    this.requests.push({ command, button, send });
    cx.notify();
    this.drain(cx);
  }

  // Shows a play/pause press at once; freezes or starts the clock from where it is.
  /** @param {{ playing: boolean }} change */
  optimistic({ playing }) {
    this.player = { ...this.player, playing };
    if (this.clock) this.clock = { ...this.clock, position: this.position(), at: Date.now(), playing };
  }

  /**
   * Plays (or starts `body.context_uri`). With no active device, starts on one: the desktop app
   * here is launched hidden when no device is online at all.
   * @param {Context} cx @param {{ context_uri: string } | undefined} body
   */
  async play(cx, body) {
    try { return await api(cx, "PUT", "/me/player/play", body ? { body } : {}); }
    catch (e) { if (!isKind(e, "nodevice")) throw e; }
    const devices = async () => (await api(cx, "GET", "/me/player/devices"))?.devices ?? [];
    let device = pickDevice(await devices());
    if (!device) {
      await exec("open", ["-g", "-j", "-b", "com.spotify.client"]);
      for (let i = 0; i < 20 && !device; i++) {
        await cx.sleep(500);
        device = pickDevice(await devices());
      }
    }
    if (!device) throw new Error("No Spotify device is online. Open Spotify somewhere and try again.");
    return api(cx, "PUT", "/me/player/play", { query: { device_id: device.id }, ...(body ? { body } : {}) });
  }

  /** @param {Context} cx */
  drain(cx) {
    if (this.sending) return;
    this.sending = true;
    cx.spawn(async cx => {
      while (this.requests.length) {
        const request = this.requests.shift();
        this.pressed = request.button;
        cx.notify();
        try { await request.send(cx); }
        catch (e) {
          // Undo a heart that didn't stick; a poll corrects everything else.
          if (request.command === "like" && this.player.track) this.liked.delete(this.player.track.id);
          if (isKind(e, "signin")) openSettings();
          else notify({ title: "Spotify", body: message(e), level: "warning" });
        }
      }
      this.pressed = null;
      this.sending = false;
      this.revision++;
      cx.notify();
      // Give Spotify a moment to apply it before reading it back.
      await cx.sleep(600);
      await this.refresh(cx);
    });
  }

  /** Opens the device picker under the pointer. */
  openDevices() {
    openOverlay({ mod: MOD, kind: "popup", props: { view: "devices", current: this.player.device ?? null }, width: 260, height: 240 });
  }

  /** @param {string | null} uri @param {Context} cx */
  openUri(uri, cx) {
    if (!this.mac) return;
    cx.spawn(async () => {
      try {
        // No URI: Launch Services opens or reopens the app like a Dock click.
        const result = await exec("open", ["-b", "com.spotify.client", ...(uri ? [uri] : [])]);
        if (result.code !== 0) throw new Error("Could not open the Spotify desktop app.");
      } catch (e) { notify({ title: "Spotify", body: message(e), level: "warning" }); }
    });
  }

  /** Side of the square art: the panel's width less its 10px padding. */
  coverSize() {
    return Math.max(80, (this.width || 260) - 20);
  }

  /** @param {{ width: number }} size Window px. @param {Context} cx */
  resized(size, cx) {
    const width = Math.round(size.width / (Number(settings()?.zoom) || 1));
    if (width === this.width) return;
    this.width = width;
    this.fitDock();
    cx.notify();
  }

  // The docked block's height follows the square art, plus the pin list when open.
  fitDock() {
    if (this.dock && this.width) run("layout.resize", { id: this.dock, px: this.coverSize() + 172 + this.pinsHeight() });
  }

  // Height the open pin list needs: its rows (39px each, up to 5 before it scrolls), the form, an error line.
  pinsHeight() {
    if (!this.pinsOpen) return 0;
    let content = 16; // the empty-list hint
    if (this.editing) content = 96;
    else if (this.pins.length) content = Math.min(this.pins.length, 5) * 39;
    return 12 + content + (this.pinError ? 22 : 0);
  }

  /** @param {Context} cx @param {boolean} [open] */
  togglePins(cx, open = !this.pinsOpen) {
    this.pinsOpen = open;
    this.fitDock();
    cx.notify();
  }

  /** @param {Context} cx */
  editPin(cx) {
    this.pinError = "";
    const nameField = this.nameField = InputState.new({ placeholder: "Playlist name" });
    const linkField = this.linkField = InputState.new({ placeholder: "Paste Spotify playlist link" });
    nameField.on("submit", () => linkField.focus());
    linkField.on("submit", (_e, cx) => this.savePin(cx));
    this.editing = true;
    this.fitDock();
    cx.notify();
    nameField.focus();
  }

  /** @param {Context} cx */
  endEdit(cx) {
    this.editing = false;
    this.pinError = "";
    // Hand the keyboard back to whatever had it before the fields.
    this.nameField?.blur();
    this.linkField?.blur();
    this.fitDock();
    cx.notify();
  }

  /** @param {Context} cx */
  savePin(cx) {
    const name = this.nameField.value(), link = this.linkField.value();
    this.updatePins(cx, pins => pinPlaylist(pins, name, link));
  }

  /** @param {Context} cx @param {(pins: Pin[]) => Pin[]} change */
  updatePins(cx, change) {
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async cx => {
      try {
        await fs.mkdir(directory(), { recursive: true });
        const text = await readTextFile(pinFile());
        const pins = change(readPins(text));
        await writeTextFile(pinFile(), JSON.stringify(pins, null, 2) + "\n", text);
        this.pins = pins;
        this.endEdit(cx);
      } catch (e) { this.pinError = message(e); }
      finally { this.saving = false; this.fitDock(); cx.notify(); }
    });
  }

  /** @param {Context} cx */
  render(cx) {
    // herdr.d.ts types theme() loosely; its values are #rrggbb colors.
    const t = /** @type {Theme} */ (theme());
    if (this.settings) return settingsView(this.settings, t, cx);
    if (this.devices) return devicesView(this.devices, t, cx);
    // Signed in/out, or a device picked in the popup: read the player now rather than at the next poll.
    const nudge = String(shared(AUTH_KEY)) + "|" + String(shared(NUDGE_KEY));
    if (this.nudged !== undefined && this.nudged !== nudge && this.mac && !checking()) cx.spawn(async cx => this.refresh(cx));
    this.nudged = nudge;
    return panel(this, t);
  }
}
