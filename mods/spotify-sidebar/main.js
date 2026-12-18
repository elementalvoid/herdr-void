import { View } from "gpui-kit";
import { InputState, SliderState } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, props, readTextFile, run, settings, theme, window, writeTextFile } from "herdr";
import * as fs from "fs/promises";
// ast-grep-ignore: enforce-node-protocol-js -- this runtime resolves only the bare "os" ("node:os" fails to load).
import { platform } from "os";
import { pinPlaylist, readPins } from "./pins.js";
import { coverAsset } from "./display.js";
import { panel } from "./views.js";
import { openSettings, settingsState, settingsView } from "./settings.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./spotify").Player} Player */
/** @typedef {import("./spotify").Pin} Pin */

const MOD = "spotify-sidebar";
const directory = () => appHome() + "/data/" + MOD;
const pinFile = () => directory() + "/playlists.json";
/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);
const transportKeys = ["toggle", "play", "pause", "previous", "next", "louder", "quieter", "like"];

/**
 * Runs one macos.jxa command and returns its parsed reply.
 * @param {string} command
 * @param {...string} args
 * @returns {Promise<Player & { ok: true }>}
 */
async function spotify(command, ...args) {
  // Leave time for macOS's first Automation / Accessibility prompts on a deliberate press.
  const timeout = command === "state" ? 15000 : 90000;
  const r = await exec("osascript", ["-l", "JavaScript", appHome() + "/mods/" + MOD + "/macos.jxa", command, ...args],
    { timeout });
  if (r.code !== 0) throw new Error(r.stderr?.trim() || "The Spotify helper did not answer.");
  let result;
  try { result = JSON.parse(r.stdout.trim()); }
  catch { throw new Error("The Spotify helper sent an unreadable reply."); }
  if (!result.ok) throw new Error(result.error || "Spotify did not answer.");
  return result;
}

export default class SpotifySidebar extends View {
  /** @param {unknown} _p @param {Context} cx */
  init(_p, cx) {
    // Opened as the settings dialog: none of the player's state or polling.
    if (props()?.view === "settings") { this.settings = settingsState(cx); return; }
    // block: the layout block id the docked player resizes when its pin list opens.
    /** @type {string | undefined} */
    this.dock = (/** @type {{ block?: string } | null} */ (props()) ?? {}).block;
    const localOS = platform();
    this.mac = localOS === "darwin" || localOS === "macos";
    /** @type {Player} */
    this.player = {};
    this.revision = 0;
    this.observed = 0;
    /** @type {import("./spotify").Request[]} */
    this.requests = [];
    /** @type {import("./spotify").PlayIntent | null} */
    this.playIntent = null;
    this.sending = false;
    /** @type {string | null} The control drawn pressed while its command sends. */
    this.pressed = null;
    /** @type {string | null} A Like toggle in flight. */
    this.desktopAction = null;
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
    /** @type {number | null} The last level the panel sent; Spotify often reads it back 1 lower. */
    this.sentVolume = null;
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
      await this.refresh(cx);
      for (;;) {
        await cx.sleep(this.pollDelay());
        if (window()?.active !== false) await this.refresh(cx);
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
   * Milliseconds to the next poll. Polls rather than waits for Spotify's notifications, and wakes
   * just after the playing track should end, so the next one shows at once rather than at the next poll.
   */
  pollDelay() {
    if (this.player.error) return 10000;
    const left = this.clock?.playing ? (this.clock.duration - this.position()) * 1000 : Infinity;
    return Math.min(3500, Math.max(0, left) + 400);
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

  /** @param {Context} cx @returns {Promise<Player | undefined>} */
  async refresh(cx) {
    const revision = this.revision;
    const started = Date.now();
    /** @type {Player} */
    let state;
    try { state = await spotify("state"); }
    catch (e) { state = { error: message(e) }; }
    const observed = state.observed ?? (state.error ? started : Date.now());
    if (this.sending || revision !== this.revision || observed < this.observed) return;
    this.observed = observed;
    if (state.paused && !state.track && this.player.track) state.track = this.player.track;
    const intent = this.playIntent;
    if (intent && (!state.running || state.error || (state.track && state.track.id !== intent.track)))
      this.playIntent = null;
    // A readback within 1 of the level sent is that level; anything else was changed in Spotify.
    if (this.sentVolume != null && state.volume != null) {
      if (Math.abs(state.volume - this.sentVolume) <= 1) state.volume = this.sentVolume;
      else this.sentVolume = null;
    }
    this.player = this.playIntent ? { ...state, playing: this.playIntent.playing } : state;
    this.syncClock(this.player, observed);
    if (this.dragVolume == null) this.volume.set_value(state.volume ?? 0);
    this.loadCover(cx, state.track?.art);
    cx.notify();
    return state;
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
        if (!await fs.exists(file)) await spotify("cover", url, file);
        if (await fs.exists(file) && this.coverRequest === path) {
          this.cover = path;
          cx.notify();
        }
      } catch { /* Keep the record sleeve while the art is unavailable. */ }
    });
  }

  // Spotify's scripting can't read liked state, so this toggles it with Spotify's own ⌥⇧B.
  /** @param {Context} cx @param {string | undefined} track */
  toggleLike(cx, track) {
    if (this.desktopAction || !track?.startsWith("spotify:track:")) return;
    this.desktopAction = "like";
    cx.notify();
    cx.spawn(async cx => {
      try {
        await spotify("toggle-liked-song", track);
        notify({ title: "Spotify", body: "Sent Like / Unlike to Spotify.", timeout: 1800 });
      } catch (e) { notify({ title: "Spotify", body: message(e), level: "warning" }); }
      finally { this.desktopAction = null; cx.notify(); }
    });
  }

  /**
   * Queues a transport command. `value`: the volume level, the track to like, or the playlist URI to play.
   * @param {string} command @param {Context} cx @param {string | number} [value]
   */
  control(command, cx, value) {
    if (!this.mac) return;
    const s = this.player;
    if (command === "like") {
      this.toggleLike(cx, value == null ? s.track?.id : String(value));
      return;
    }
    if (command === "louder" || command === "quieter") {
      // Snap to even levels, so every press moves exactly 2% even from an odd level.
      const base = 2 * Math.round((this.sentVolume ?? s.volume ?? 0) / 2);
      value = Math.max(0, Math.min(100, base + (command === "louder" ? 2 : -2)));
      command = "volume";
    }
    if (["previous", "next", "volume"].includes(command) && !s.running) return;
    const args = value == null ? [] : [String(value)];
    if (command === "toggle" && s.running && s.track) {
      command = s.playing ? "pause" : "play";
    }
    const playback = command === "play" || command === "pause";
    const button = playback ? "toggle" : command;
    if (playback) {
      const playing = command === "play";
      if (this.playIntent?.playing === playing) return;
      this.playIntent = { playing, track: s.track?.id };
      this.player = { ...s, playing };
      // Freeze or start the clock now; the poll that confirms it keeps this anchor.
      const position = this.position();
      if (this.clock) this.clock = { ...this.clock, position, at: Date.now(), playing };
    } else if (command === "volume") {
      this.sentVolume = Math.round(Number(value));
      this.player = { ...s, volume: this.sentVolume };
      this.volume.set_value(this.sentVolume);
    } else {
      this.playIntent = null;
    }
    this.revision++;
    // Slider releases and repeated volume keys can replace an unsent level.
    // Every skip and play/pause press keeps its place in the sequence.
    if (command === "volume" && this.requests.at(-1)?.command === "volume") this.requests.pop();
    this.requests.push({ command, button, args, intent: playback ? this.playIntent : null });
    cx.notify();
    this.drain(cx);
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
        try {
          await spotify(request.command, ...request.args);
        } catch (e) {
          if (request.intent && this.playIntent === request.intent) this.playIntent = null;
          notify({ title: "Spotify", body: message(e), level: "warning" });
        }
      }
      this.pressed = null;
      this.sending = false;
      cx.notify();
      // A readback is independent of the next press.
      await this.confirmPlayback(cx);
    });
  }

  /** @param {Context} cx */
  async confirmPlayback(cx) {
    const intent = this.playIntent, revision = this.revision;
    if (!intent) { await this.refresh(cx); return; }
    let matches = 0;
    for (let attempt = 0; attempt < 5; attempt++) {
      const state = await this.refresh(cx);
      if (this.playIntent !== intent || revision !== this.revision) return;
      if (state) matches = state.playing === intent.playing ? matches + 1 : 0;
      if (matches === 2) { this.playIntent = null; return; }
      // Spotify can report its old state just after an Apple event. If a Pause
      // actually failed to stick on the same track, send one idempotent Pause.
      if (attempt === 2 && !intent.retried && !intent.playing && state?.playing && state.track?.id === intent.track) {
        intent.retried = true;
        this.requests.push({ command: "pause", button: "toggle", args: [], intent });
        this.drain(cx);
        return;
      }
      await cx.sleep(150);
      if (this.playIntent !== intent || revision !== this.revision) return;
    }
    this.playIntent = null;
    const state = await this.refresh(cx);
    if (revision === this.revision && state?.running && state.playing !== intent.playing)
      notify({ title: "Spotify", body: intent.playing ? "Spotify did not start playing." : "Spotify did not stay paused.", level: "warning" });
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
    if (this.dock && this.width) run("layout.resize", { id: this.dock, px: this.coverSize() + 128 + this.pinsHeight() });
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
    if (this.settings) return settingsView(this.settings, /** @type {import("./views.js").Theme} */ (theme()), cx);
    // herdr.d.ts types theme() loosely; its values are #rrggbb colors.
    return panel(this, /** @type {import("./views.js").Theme} */ (theme()));
  }
}
