import { View } from "gpui-kit";
import { SliderState } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, openOverlay, props, run, settings, shared, theme, window } from "herdr";
import * as fs from "fs/promises";
// ast-grep-ignore: enforce-node-protocol-js -- this runtime resolves only the bare "os" ("node:os" fails to load).
import { platform } from "os";
import { coverAsset } from "./display.js";
import { UP_NEXT_HEIGHT, panel } from "./views.js";
import { openSettings, settingsState, settingsView } from "./settings.js";
import { devicesState, devicesView, loadComputerNames } from "./devices.js";
import { PLAY_KEY, openPlaylists, playlistsState, playlistsView } from "./playlists.js";
import { openSearch, searchState, searchView } from "./search.js";
import { api } from "./web.js";
import { nextRepeat, pickDevice, playlistOf, toPlayer } from "./player.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./views.js").Theme} Theme */
/** @typedef {import("./spotify").Player} Player */

const MOD = "spotify-sidebar";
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
 * Runs one command in the Spotify desktop app (desktop.jxa). The Web API can't control a restricted
 * device (Sonos answers 403 "Restricted device"), but the desktop app controlling it can.
 * @param {string} command play, pause, next, previous, play-uri, volume, seek, shuffle or repeat
 * @param {string | number | boolean} [value] @param {string} [track] With play-uri: the track to start the context at.
 */
async function desktop(command, value, track) {
  const r = await exec("osascript", ["-l", "JavaScript", appHome() + "/mods/" + MOD + "/desktop.jxa", command,
    ...(value === undefined ? [] : [String(value)]), ...(track ? [track] : [])], { timeout: 30000 });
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
    if (view === "playlists") { this.playlists = playlistsState(cx); return; }
    if (view === "search") { this.search = searchState(cx); return; }
    // block: the layout block id the docked player resizes to fit.
    /** @type {string | undefined} */
    this.dock = (/** @type {{ block?: string } | null} */ (props()) ?? {}).block;
    const localOS = platform();
    this.mac = localOS === "darwin" || localOS === "macos";
    /** @type {Player} */
    this.player = {};
    this.revision = 0;
    /** Date.now() of the last player read; polls count from it. */
    this.lastRead = 0;
    /** Read the player at the next tick (the pointer reached the panel). */
    this.wake = false;
    /** @type {import("./spotify").Request[]} */
    this.requests = [];
    this.sending = false;
    /** @type {string | null} The control drawn pressed while its command sends. */
    this.pressed = null;
    /** @type {Map<string, boolean | null>} Saved-in-library per track URI; null while asking. */
    this.liked = new Map();
    /** @type {{ uri: string, title: string, artist: string }[]} The next tracks, from GET /me/player/queue. */
    this.queue = [];
    /** @type {string | null} The track the queue was read for; it's read again when that changes. */
    this.queueFor = null;
    /** @type {Map<string, string>} Names of playlists playback started from, by URI. */
    this.contexts = new Map();
    /** @type {string | null} The asset path drawn as the sleeve. */
    this.cover = null;
    /** @type {string | null} */
    this.coverRequest = null;
    this.coverRetry = 0;
    this.hovered = false;
    this.coverHovered = false;
    /** @type {"playlists" | "search" | "device" | null} The toolbar button showing its name. */
    this.toolHovered = null;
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
    if (!this.mac) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "settings") openSettings();
        else if (command === "playlists") openPlaylists(this.player.context);
        else if (command === "search") openSearch();
        // From the Playlists dialog: the playlist it left in PLAY_KEY.
        else if (command === "play-picked") {
          const picked = /** @type {{ uri?: string, track?: string } | undefined} */ (shared(PLAY_KEY));
          if (picked?.uri) this.control("play-uri", cx, picked.uri, picked.track);
        }
        // A track added to the queue in the Search dialog: read Up next again.
        else if (command === "queue-changed") { this.queueFor = null; await this.refresh(cx); }
        // Sign-in changed or a device was picked: read the player now rather than at the next poll.
        else if (command === "refresh") await this.refresh(cx);
        else if (transportKeys.includes(command)) this.control(command, cx);
      }
    });
    cx.spawn(async cx => {
      await loadComputerNames();
      await this.refresh(cx);
      // Ticks every second without calling Spotify; reads the player when a poll is due, when Herdr
      // becomes the active window, or when the pointer reached the panel (wake).
      let wasActive = window()?.active !== false;
      for (;;) {
        await cx.sleep(1000);
        const active = window()?.active !== false;
        const focused = active && !wasActive;
        wasActive = active;
        if (window()?.visible === false) continue;
        if (focused || this.wake || Date.now() - this.lastRead >= this.pollDelay()) {
          this.wake = false;
          await this.refresh(cx);
        }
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
    // Paused or no device: only changes made elsewhere (a phone, the Spotify app) can show up, and
    // focus/hover read those anyway. Spotify doesn't publish its quota, so stay frugal.
    if (!this.clock?.playing) return 30000;
    return Math.min(5000, Math.max(0, (this.clock.duration - this.position()) * 1000) + 600);
  }

  // The pointer reached the panel: read the player at the next tick unless it was just read.
  wakeOnHover() {
    if (Date.now() - this.lastRead > 3000) this.wake = true;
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
    this.lastRead = Date.now();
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
    this.loadQueue(cx, state);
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

  // Read when the track or what it plays from changes, not on every poll: the queue only moves then.
  /** @param {Context} cx @param {Player} state */
  loadQueue(cx, state) {
    const key = state.track ? `${state.track.id}|${state.context ?? ""}|${state.shuffle}` : null;
    if (key === this.queueFor) return;
    this.queueFor = key;
    if (!key) { this.queue = []; return; }
    cx.spawn(async cx => {
      try {
        const items = (await api(cx, "GET", "/me/player/queue"))?.queue ?? [];
        if (this.queueFor !== key) return;
        this.queue = items.slice(0, 3).map((/** @type {any} */ q) => ({
          uri: q.uri, title: q.name,
          artist: q.artists?.map((/** @type {{ name: string }} */ a) => a.name).join(", ") || q.show?.name || "",
        }));
      } catch { this.queueFor = null; /* Try again at the next poll. */ }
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
   * `track`, with play-uri: start the context (album, playlist) at this track.
   * @param {string} command @param {Context} cx @param {string | number} [value] @param {string} [track]
   */
  control(command, cx, value, track) {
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
    /** @type {[string, (string | number | boolean)?, string?] | null} The same command for the desktop app, used while a restricted device plays. */
    let script = null;
    const restricted = Boolean(s.device?.restricted);
    let button = command;
    switch (command) {
      case "play":
      case "play-uri": {
        /** @type {{ context_uri: string, offset?: { uri: string } } | undefined} */
        const body = command === "play-uri" ? { context_uri: String(value), ...(track ? { offset: { uri: track } } : {}) } : undefined;
        button = command === "play" ? "toggle" : command;
        send = cx => this.play(cx, body);
        script = body ? ["play-uri", body.context_uri, track] : ["play"];
        this.optimistic({ playing: true });
        break;
      }
      case "pause":
        button = "toggle";
        send = cx => api(cx, "PUT", "/me/player/pause");
        script = ["pause"];
        this.optimistic({ playing: false });
        break;
      case "next":
      case "previous":
        send = cx => api(cx, "POST", "/me/player/" + command);
        script = [command];
        break;
      case "volume": {
        const level = Math.round(Number(value));
        send = cx => api(cx, "PUT", "/me/player/volume", { query: { volume_percent: String(level) } });
        script = ["volume", level];
        this.player = { ...s, volume: level };
        this.volume.set_value(level);
        break;
      }
      case "seek": {
        const seconds = Math.max(0, Number(value));
        send = cx => api(cx, "PUT", "/me/player/seek", { query: { position_ms: String(Math.round(seconds * 1000)) } });
        script = ["seek", seconds.toFixed(1)];
        if (this.clock) this.clock = { ...this.clock, position: seconds, at: Date.now() };
        break;
      }
      case "shuffle": {
        const on = !s.shuffle;
        send = cx => api(cx, "PUT", "/me/player/shuffle", { query: { state: String(on) } });
        script = ["shuffle", on];
        this.player = { ...s, shuffle: on };
        break;
      }
      case "repeat": {
        // The desktop app's repeat is on/off only, so a restricted device skips "this track".
        let mode = nextRepeat(s.repeat);
        if (restricted && mode === "track") mode = "off";
        send = cx => api(cx, "PUT", "/me/player/repeat", { query: { state: mode } });
        script = ["repeat", mode !== "off"];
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
      case "skip": {
        // Up next: there's no "jump to queue item" call, so press Next that many times.
        const times = Math.max(1, Math.min(20, Math.round(Number(value))));
        send = async cx => { for (let i = 0; i < times; i++) await api(cx, "POST", "/me/player/next"); };
        script = null;
        if (restricted) send = async () => { for (let i = 0; i < times; i++) await desktop("next"); };
        break;
      }
      case "device":
        send = cx => api(cx, "PUT", "/me/player", { body: { device_ids: [String(value)] } });
        break;
      default: return;
    }
    if (restricted && script) {
      const [op, arg, arg2] = script;
      send = () => desktop(op, arg, arg2);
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
   * @param {Context} cx @param {{ context_uri: string, offset?: { uri: string } } | undefined} body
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

  // The docked block's height follows the square art.
  fitDock() {
    if (this.dock && this.width) run("layout.resize", { id: this.dock, px: this.coverSize() + 152 + UP_NEXT_HEIGHT });
  }

  /** @param {Context} cx */
  render(cx) {
    // herdr.d.ts types theme() loosely; its values are #rrggbb colors.
    const t = /** @type {Theme} */ (theme());
    if (this.settings) return settingsView(this.settings, t, cx);
    if (this.devices) return devicesView(this.devices, t, cx);
    if (this.playlists) return playlistsView(this.playlists, t);
    if (this.search) return searchView(this.search, t);
    return panel(this, t);
  }
}
