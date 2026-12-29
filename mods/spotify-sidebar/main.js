// biome-ignore-all lint/style/useNodejsImportProtocol: Herdr's mod runtime resolves only bare built-in names ("node:os" fails to load).
import { View } from "gpui-kit";
import { SliderState } from "gpui-base";
import { appHome, checking, exec, nextCommand, notify, openOverlay, props, run, settings, setShared, shared, theme, window } from "herdr";
import * as fs from "fs/promises";
// ast-grep-ignore: enforce-node-protocol-js -- Herdr's mod runtime resolves only bare built-in names ("node:os" fails to load).
import { platform } from "os"; // pi-lens-ignore: enforce-node-protocol-js
import { coverAsset, downloadCover } from "./display.js";
import { upNextHeight, panel } from "./views.js";
import { openSettings, settingsState, settingsView } from "./settings.js";
import { CONNECT_KEY, SONOS_KEY, devicesState, devicesView, isThisComputer, leaveSonos, loadComputerNames, resumeHandoff, transfer } from "./devices.js";
import { PLAY_KEY, openPlaylists, playlistsState, playlistsView } from "./playlists.js";
import { openSearch, searchState, searchView } from "./search.js";
import { detailsState, detailsView, openDetails } from "./details.js";
import { SKIP_KEY, openUpNext, upNextState, upNextView } from "./upnext.js";
import { api } from "./web.js";
import { nextRepeat, pickDevice, playMode, playlistOf, toPlayer } from "./player.js";
import { isSonosRoom, sonos, sonosRead, sonosUpNext } from "./sonos.js";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./views.js").Theme} Theme */
/** @typedef {import("./spotify").Player} Player */

const MOD = "spotify-sidebar";
/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);
// These need a device that's already playing something.
const NEEDS_PLAYBACK = new Set(["previous", "next", "volume", "seek", "shuffle", "repeat", "pause"]);
const transportKeys = ["toggle", "play", "pause", "previous", "next", "louder", "quieter", "like", "shuffle", "repeat"];

// Only the current cover and the next song's are kept (Spotify's terms: cache content only as strictly necessary).
/** @param {(string | null)[]} keep Asset paths. */
async function pruneCovers(keep) {
  const dir = `${appHome()}/data/spotify-sidebar/art`;
  for (const name of await fs.readdir(dir)) {
    if (/^(?:[a-f0-9]{40}|sonos-[a-f0-9]{16})\.jpg$/.test(name) && !keep.includes(`data/spotify-sidebar/art/${name}`)) { await fs.unlink(`${dir}/${name}`); }
  }
}

/**
 * Runs one command in the Spotify desktop app (desktop.jxa). The Web API can't control a restricted
 * device (Sonos answers 403 "Restricted device"), but the desktop app controlling it can.
 * @param {string} command play, pause, next, previous, play-uri, volume, seek, shuffle or repeat
 * @param {string | number | boolean} [value] @param {string} [track] With play-uri: the track to start the context at.
 */
async function desktop(command, value, track) {
  const r = await exec("osascript", ["-l", "JavaScript", `${appHome()}/mods/${MOD}/desktop.jxa`, command,
    ...(value === undefined ? [] : [String(value)]), ...(track ? [track] : [])], { timeout: 30000 });
  if (/-1743/.test(r.stderr)) { throw permissionError("Allow Herdr to control Spotify in Privacy & Security → Automation.", "Automation"); }
  if (r.code !== 0) { throw new Error(r.stderr.trim() || "The Spotify app did not answer."); }
  const out = r.stdout.trim();
  if (out === "closed") { throw new Error("Open the Spotify app: it's what controls this device."); }
  return out;
}

/** An error whose fix is a macOS permission; drain opens that System Settings pane. @param {string} msg @param {string} pane */
const permissionError = (msg, pane) =>
  Object.assign(new Error(msg), { settings: `x-apple.systempreferences:com.apple.preference.security?Privacy_${pane}` });

// Puts Spotify's web UI (the device menu) in the accessibility tree, for desktop.jxa connect.
const AX_FLAG = "--force-renderer-accessibility";

/** The running desktop app's command line, or null when it isn't running. */
async function desktopArgs() {
  const r = await exec("pgrep", ["-x", "Spotify"]);
  const pid = r.code === 0 ? r.stdout.trim().split("\n")[0] : "";
  if (!pid) { return null; }
  const ps = await exec("ps", ["-o", "args=", "-p", pid]);
  return ps.stdout;
}

/** What desktop.jxa connect's answers mean, for the ones that aren't "ok". @param {string} name */
const connectFailures = name => /** @type {Record<string, string>} */ ({
  // Herdr is ad-hoc signed: an update invalidates a grant that still shows as on.
  noaccess: "Allow Herdr in Privacy & Security → Accessibility (already on? remove it with − and add it again), then restart Herdr.",
  noui: "The Spotify app's device menu isn't reachable. Quit Spotify and pick the device again.",
  notlisted: `The Spotify app doesn't list ${name} right now. Pick it in the app's device menu.`,
});

/**
 * Runs one command on a restricted device that isn't a Sonos room, through the desktop app.
 * @param {string} command @param {string | number | boolean} [value] @param {string} [track]
 */
async function restrictedSend(command, value, track) {
  // Hiding the window it shows takes seconds: don't hold the queue (and the sidebar's refresh) for it.
  if (command === "play-uri") { desktop("hide-play").catch(() => { /* Only cosmetic. */ }); }
  await desktop(command, value, track);
}

/**
 * Launches the desktop app in the background and waits up to 20 s for `find` to see its device.
 * @template T @param {Context} cx @param {() => Promise<T | null>} find @returns {Promise<T | null>}
 */
async function launchDesktop(cx, find) {
  await exec("open", ["-g", "-j", "-b", "com.spotify.client", "--args", AX_FLAG]);
  // A cold start shows its window anyway: hide it in the background (that runs for 10 s; don't wait).
  desktop("hide").catch(() => { /* Only cosmetic. */ });
  /** @type {T | null} */
  let device = null;
  for (let i = 0; i < 40 && !device; i++) {
    await cx.sleep(500);
    device = await find();
  }
  return device;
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
    if (view === "details") { this.details = detailsState(cx); return; }
    if (view === "upnext") { this.upnext = upNextState(cx); return; }
    // block: the layout block id the docked player resizes to fit.
    /** @type {string | undefined} */
    this.dock = (props())?.block;
    /** @type {number | undefined} The last height asked of the docked block. */
    this.dockPx = undefined;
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
    /** @type {{ uri: string, title: string, artist: string, art?: string }[]} The next tracks, from GET /me/player/queue. */
    this.queue = [];
    /** @type {Map<string, string>} Spotify art URLs by track URI, learned while prefetching the next cover. */
    this.artFor = new Map();
    /** @type {string | null} The next song's cover, saved ahead (an asset path). */
    this.nextCover = null;
    /** @type {string | null} The track URI the next cover was fetched for. */
    this.prefetched = null;
    /** @type {string | null} The track the queue was read for; it's read again when that changes. */
    this.queueFor = null;
    /** @type {Map<string, string>} Names of playlists playback started from, by URI. */
    this.contexts = new Map();
    /** @type {string | undefined} What the sidebar last started on the Sonos room: its queue holds it. */
    this.sonosContext = undefined;
    /** @type {string | null} The asset path drawn as the sleeve. */
    this.cover = null;
    /** @type {string | null} */
    this.coverRequest = null;
    this.coverRetry = 0;
    this.hovered = false;
    this.coverHovered = false;
    /** @type {string} The device a connect request is picking in the desktop app. */
    this.connecting = "";
    /** @type {"playlists" | "search" | "device" | null} The toolbar button showing its name. */
    this.toolHovered = null;
    /** @type {number} The panel's width in px at zoom 1; the art is a full-width square. */
    this.width = 0;
    /** @type {Map<string, import("./spotify").Marquee>} */
    this.marquees = new Map();
    /** @type {number | null} */
    this.dragVolume = null;
    /** @type {number | null} How far along (0–1) the seek bar is being dragged; null when it isn't. */
    this.seekDrag = null;
    /** The pointer is over the seek bar or the volume row: their dots show then (and while dragged). */
    this.seekHovered = false;
    this.volumeHovered = false;
    /** @type {import("./spotify").Clock | null} The panel's own playback clock. */
    this.clock = null;
    this.volume = SliderState.new({ min: 0, max: 100, step: 1, value: 0 });
    this.volume.on("change", (v, cx) => { this.dragVolume = Number(v); cx.notify(); });
    this.volume.on("release", (v, cx) => { this.dragVolume = null; this.control("volume", cx, Number(v)); });
    if (checking()) { return; }
    if (!this.mac) { return; }
    cx.spawn(async cx => {
      for (;;) { await this.onCommand(await nextCommand(), cx); }
    });
    cx.spawn(cx => this.poll(cx));
    cx.spawn(cx => this.tick(cx));
  }

  /**
   * Reads the player when a poll is due, when Herdr becomes the active window, or when the pointer
   * reached the panel (wake). Ticks every second without calling Spotify.
   * @param {Context} cx
   */
  async poll(cx) {
    await loadComputerNames();
    await this.refresh(cx);
    let wasActive = window()?.active !== false;
    for (;;) {
      await cx.sleep(1000);
      const active = window()?.active !== false;
      const focused = active && !wasActive;
      wasActive = active;
      if (window()?.visible === false) { continue; }
      if (focused || this.wake || Date.now() - this.lastRead >= this.pollDelay()) {
        this.wake = false;
        await this.refresh(cx);
      }
    }
  }

  /**
   * Redraws just after the displayed second rolls over, so the time advances by exactly one.
   * @param {Context} cx
   */
  async tick(cx) {
    for (;;) {
      if (!this.clock?.playing || window()?.visible === false) { await cx.sleep(1000); continue; }
      await cx.sleep(Math.ceil((1 - this.position() % 1) * 1000) + 20);
      cx.notify();
    }
  }

  /**
   * Milliseconds to the next poll. The Web API has no push events, so the panel polls, and wakes
   * just after the playing track should end, so the next one shows at once rather than at the next poll.
   */
  pollDelay() {
    if (this.player.signin) { return 30000; }
    if (this.player.error) { return 10000; }
    // Paused or no device: only changes made elsewhere (a phone, the Spotify app) can show up, and
    // focus/hover read those anyway. Spotify doesn't publish its quota, so stay frugal.
    if (!this.clock?.playing) { return 30000; }
    return Math.min(5000, Math.max(0, (this.clock.duration - this.position()) * 1000) + 600);
  }

  // The pointer reached the panel: read the player at the next tick unless it was just read.
  wakeOnHover() {
    if (Date.now() - this.lastRead > 3000) { this.wake = true; }
  }

  /** The playing track's position in seconds, from the panel's clock. */
  position() {
    const c = this.clock;
    if (!c) { return 0; }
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
    if (c && c.id === t.id && c.playing === playing && Math.abs(this.position() - (reported + (playing ? (Date.now() - at) / 1000 : 0))) <= 1.5) { return; }
    this.clock = { id: t.id, duration: t.duration, position: reported, at, playing };
  }

  /** @param {Context} cx */
  async refresh(cx) {
    this.lastRead = Date.now();
    const revision = this.revision;
    const started = Date.now();
    /** @type {Player} */
    let state;
    try { state = await this.readPlayer(cx); }
    catch (e) { state = { error: message(e), signin: isKind(e, "signin") }; }
    // A press while this was in flight wins over what Spotify said before it.
    if (this.sending || revision !== this.revision) { return; }
    const observed = Math.round((started + Date.now()) / 2);
    // Keep showing the last track through a transient error.
    if (state.error && !state.signin && this.player.track) { state = { ...this.player, error: state.error }; }
    this.player = { ...state, observed };
    this.syncClock(this.player, observed);
    if (this.dragVolume == null) { this.volume.set_value(state.volume ?? 0); }
    this.loadCover(cx, state.track?.art);
    this.loadLiked(cx, state.track?.id);
    this.loadContext(cx, state.context);
    this.loadQueue(cx, state);
    this.fitDock();
    cx.notify();
  }

  /**
   * The player now: the Sonos room's over UPnP while one is picked, else Spotify's.
   * @param {Context} cx @returns {Promise<Player>}
   */
  async readPlayer(cx) {
    const room = this.room();
    let state = room ? await sonosRead(room, this.sonosContext) : toPlayer(await api(cx, "GET", "/me/player", { query: { additional_types: "episode" } }));
    // Spotify Connect playing on a Sonos room (picked in a Spotify app): take the room over UPnP from now on.
    const d = state.device;
    if (!room && d?.restricted && await isSonosRoom(d.name)) {
      setShared(SONOS_KEY, d.name);
      this.sonosContext = undefined;
      state = await sonosRead(d.name, undefined);
    }
    // A Sonos serves art per song from the speaker; Spotify's, saved when this song was next, shows at once.
    const track = state.device?.sonos ? state.track : null;
    const known = track && this.artFor.get(track.id);
    if (track && known) { track.art = known; }
    return state;
  }

  /** @param {Context} cx @param {string | undefined} url */
  loadCover(cx, url) {
    const path = coverAsset(url);
    if (path === this.coverRequest && (this.cover || Date.now() < this.coverRetry)) { return; }
    this.coverRequest = path;
    // Keep the last cover up while the next one downloads (about 0.5 s from a Sonos), so a song change
    // doesn't flash the record sleeve; the sleeve shows only with no art, or when the download fails.
    if (!path) { this.cover = null; return; }
    this.coverRetry = Date.now() + 60000;
    cx.spawn(async cx => {
      try {
        await downloadCover(String(url), path);
        if (this.coverRequest !== path) { return; }
        this.cover = path;
        cx.notify();
        await pruneCovers([path, this.nextCover]);
      } catch {
        // The record sleeve rather than the last song's art.
        if (this.coverRequest === path) { this.cover = null; cx.notify(); }
      }
    });
  }

  // Asked once per track; the heart and Like/Unlike presses keep it current after that.
  /** @param {Context} cx @param {string | undefined} uri */
  loadLiked(cx, uri) {
    if (!uri || this.liked.has(uri) || !/^spotify:(track|episode):/.test(uri)) { return; }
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
    if (!id || this.contexts.has(uri)) { return; }
    this.contexts.set(uri, "");
    cx.spawn(async cx => {
      try { this.contexts.set(uri, (await api(cx, "GET", `/playlists/${id}`, { query: { fields: "name" } }))?.name ?? ""); }
      catch { /* Liked Songs and other private collections have no readable name: show none. */ }
      cx.notify();
    });
  }

  // Read when the track or what it plays from changes, not on every poll: the queue only moves then.
  /** @param {Context} cx @param {Player} state */
  loadQueue(cx, state) {
    const key = state.track ? `${state.track.id}|${state.context ?? ""}|${state.shuffle}` : null;
    if (key === this.queueFor) { return; }
    this.queueFor = key;
    if (!key) { this.queue = []; return; }
    const room = this.room();
    cx.spawn(async cx => {
      try {
        const items = room ? await sonosUpNext(room, 3)
          : ((await api(cx, "GET", "/me/player/queue"))?.queue ?? []).slice(0, 3).map((/** @type {any} */ q) => ({
            uri: q.uri, title: q.name,
            artist: q.artists?.map((/** @type {{ name: string }} */ a) => a.name).join(", ") || q.show?.name || "",
            art: (q.album?.images ?? q.images)?.[0]?.url,
          }));
        if (this.queueFor !== key) { return; }
        this.queue = items;
        this.prefetchCover(cx);
      } catch { this.queueFor = null; /* Try again at the next poll. */ }
      this.fitDock();
      cx.notify();
    });
  }

  /**
   * Saves the next song's cover ahead, so the song change shows it at once. The Web API queue carries
   * its art; a Sonos queue doesn't, so that costs one GET /tracks/{id} per song (the batch call is gone).
   * @param {Context} cx
   */
  prefetchCover(cx) {
    const next = this.queue[0];
    if (!next || next.uri === this.prefetched) { return; }
    this.prefetched = next.uri;
    cx.spawn(async cx => {
      try {
        const id = /^spotify:track:([A-Za-z0-9]+)$/.exec(next.uri)?.[1];
        const url = next.art ?? (id ? (await api(cx, "GET", `/tracks/${id}`))?.album?.images?.[0]?.url : undefined);
        const path = coverAsset(url);
        if (!path || this.prefetched !== next.uri) { return; }
        await downloadCover(String(url), path);
        // Only the current song's entry is ever read again: keep the map from growing over a long session.
        if (this.artFor.size > 20) { this.artFor.clear(); }
        this.artFor.set(next.uri, String(url));
        this.nextCover = path;
      } catch { this.prefetched = null; /* The speaker's art (or the API's) still loads when the song starts. */ }
    });
  }

  /** The Sonos room the sidebar plays on over UPnP (picked, or found playing), else null. */
  room() {
    const name = shared(SONOS_KEY);
    return typeof name === "string" && name ? name : null;
  }

  /** What playback started from, for the line under the track: a playlist's name or the album. */
  contextName() {
    const s = this.player, uri = s.context;
    if (!uri) { return ""; }
    if (uri.startsWith("spotify:album:")) { return s.track?.album ?? ""; }
    return this.contexts.get(uri) ?? "";
  }

  /**
   * Handles a mod command: a key binding, or a dialog asking the panel to act.
   * @param {string} command @param {Context} cx
   */
  async onCommand(command, cx) {
    switch (command) {
      case "settings": openSettings(); break;
      case "playlists": openPlaylists(this.player.context); break;
      case "search": openSearch(); break;
      case "queue": openUpNext(); break;
      case "details": if (this.player.track?.id?.startsWith("spotify:track:")) { openDetails(this.player.track.id); } break;
      // From the Playlists dialog: the playlist it left in PLAY_KEY.
      case "play-picked": {
        const picked = /** @type {{ uri?: string, track?: string } | undefined} */ (shared(PLAY_KEY));
        if (picked?.uri) { this.control("play-uri", cx, picked.uri, picked.track); }
        break;
      }
      // From the Up next dialog: the row it left in SKIP_KEY.
      case "skip-picked": {
        const picked = /** @type {{ times?: number } | undefined} */ (shared(SKIP_KEY));
        if (picked?.times) { this.control("skip", cx, picked.times); }
        break;
      }
      // The queue changed in a dialog: read Up next again, and once more shortly after, since
      // Spotify's GET /me/player/queue can lag an add (and while paused nothing else rereads it).
      case "queue-changed":
        this.queueFor = null;
        await this.refresh(cx);
        cx.spawn(async cx => { await cx.sleep(2000); this.queueFor = null; await this.refresh(cx); });
        break;
      // Something liked or unliked in a dialog: forget what's known and ask again for the playing song.
      case "liked-changed": this.liked.clear(); this.loadLiked(cx, this.player.track?.id); break;
      // Sign-in changed or a device was picked: read the player now rather than at the next poll.
      case "refresh": await this.refresh(cx); break;
      // From the device picker: it can't wait for the app itself (the popup closes when Spotify starts).
      case "this-computer": this.control(command, cx); break;
      // From the device picker: a device on the LAN that isn't on the account, by name.
      case "connect": {
        const picked = /** @type {{ name?: string } | undefined} */ (shared(CONNECT_KEY));
        if (picked?.name) { this.control("connect", cx, picked.name); }
        break;
      }
      default: if (transportKeys.includes(command)) { this.control(command, cx); }
    }
  }

  /**
   * Queues a command. `value`: the volume level, seek seconds, Up next rows to skip, or playlist URI.
   * `track`, with play-uri: start the context (album, playlist) at this track.
   * @param {string} command @param {Context} cx @param {string | number} [value] @param {string} [track]
   */
  control(command, cx, value, track) {
    if (!this.mac) { return; }
    if (this.player.signin) { openSettings(); return; }
    const [name, arg] = this.resolve(command, value);
    const request = this.request(name, arg, track);
    if (!request) { return; }
    this.revision++;
    // Slider releases and repeated volume keys replace an unsent level; every other press keeps its place.
    if (name === "volume" && this.requests.at(-1)?.command === "volume") { this.requests.pop(); }
    this.requests.push(request);
    cx.notify();
    this.drain(cx);
  }

  /**
   * What a key-style command does now: louder/quieter set a volume, toggle plays or pauses.
   * @param {string} command @param {string | number} [value] @returns {[string, (string | number)?]}
   */
  resolve(command, value) {
    const s = this.player;
    if (command === "louder" || command === "quieter") {
      // Snap to even levels, so every press moves exactly 2% even from an odd level.
      const base = 2 * Math.round((s.volume ?? 0) / 2);
      return ["volume", Math.max(0, Math.min(100, base + (command === "louder" ? 2 : -2)))];
    }
    if (command === "toggle") { return [s.running && s.playing ? "pause" : "play", value]; }
    return [command, value];
  }

  /**
   * The request for a command, routed to the Sonos room while one is picked, or to the desktop app
   * while another restricted device plays; null when it can't be sent now.
   * @param {string} command @param {string | number} [value] @param {string} [track]
   * @returns {import("./spotify").Request | null}
   */
  request(command, value, track) {
    const s = this.player;
    if (NEEDS_PLAYBACK.has(command) && !s.running) { return null; }
    if (command === "volume" && s.device && !s.device.supportsVolume) { return null; }
    const built = this.build(command, value, track);
    if (!built) { return null; }
    const { button = command, script, upnp = script } = built;
    const room = this.room();
    let send = built.send;
    if (room && upnp) { send = () => sonos(room, ...upnp); }
    else if (restrictedName(this) !== null && script) { send = () => restrictedSend(...script); }
    return { command, button, send };
  }

  /**
   * A command's Web API call, the same command for the desktop app (`script`) and for a Sonos room
   * (`upnp`, else `script`), after showing its effect at once. Null for an unknown command or nothing to do.
   * @param {string} command @param {string | number} [value] @param {string} [track] @returns {Built | null}
   */
  build(command, value, track) {
    return Object.hasOwn(BUILDERS, command) ? BUILDERS[command](this, value, track) : null;
  }

  // Shows a play/pause press at once; freezes or starts the clock from where it is.
  /** @param {{ playing: boolean }} change */
  optimistic({ playing }) {
    this.player = { ...this.player, playing };
    if (this.clock) { this.clock = { ...this.clock, position: this.position(), at: Date.now(), playing }; }
  }

  /**
   * Plays (or starts `body.context_uri`). With no active device, starts on one: the desktop app
   * here is launched hidden when no device is online at all.
   * @param {Context} cx @param {{ context_uri: string, offset?: { uri: string } }} [body]
   */
  async play(cx, body) {
    try { return await api(cx, "PUT", "/me/player/play", { body }); }
    catch (e) { if (!isKind(e, "nodevice")) { throw e;  }}
    const devices = async () => (await api(cx, "GET", "/me/player/devices"))?.devices ?? [];
    let device = pickDevice(await devices());
    if (!device) { device = await launchDesktop(cx, () => devices().then(pickDevice)); }
    if (!device) { throw new Error("No Spotify device is online. Open Spotify somewhere and try again."); }
    // A device that just came online drops a play the same way it drops a transfer: make it active first.
    await transfer(cx, device.id);
    return api(cx, "PUT", "/me/player/play", { query: { device_id: device.id }, body });
  }

  /**
   * Picks a LAN device that isn't on the account in the desktop app's device menu (only Spotify's
   * apps can log a device in), then waits until Spotify reports it as the active device.
   * @param {Context} cx @param {string} name
   */
  async connectViaApp(cx, name) {
    await this.accessibleDesktop(cx, name);
    const result = await desktop("connect", name);
    if (result === "noaccess") { throw permissionError(connectFailures(name).noaccess, "Accessibility"); }
    if (result !== "ok") { throw new Error(connectFailures(name)[result] ?? `The Spotify app answered "${result}".`); }
    for (let i = 0; i < 15; i++) {
      await cx.sleep(1000);
      const now = await api(cx, "GET", "/me/player");
      if (now?.device?.name?.toLowerCase() === name.toLowerCase()) { return; }
    }
    throw new Error(`The Spotify app picked ${name}, but Spotify doesn't report it playing there. Try again.`);
  }

  /**
   * Makes sure the desktop app runs with AX_FLAG: starts it, or restarts one started without it
   * (by hand, or before this version) unless it's playing here.
   * @param {Context} cx @param {string} name The device being connected, for the error.
   */
  async accessibleDesktop(cx, name) {
    const args = await desktopArgs();
    if (args?.includes(AX_FLAG)) { return; }
    if (args !== null) {
      if (this.player.playing && this.player.device && isThisComputer(this.player.device)) {
        throw new Error(`Quit the Spotify app, then pick ${name} again: the sidebar restarts it so it can use its device menu.`);
      }
      await exec("osascript", ["-e", 'quit app id "com.spotify.client"']);
      for (let i = 0; i < 20 && await desktopArgs() !== null; i++) { await cx.sleep(500); }
    }
    await exec("open", ["-g", "-j", "-b", "com.spotify.client", "--args", AX_FLAG]);
    // Hide the cold start's window, and let the UI load before using it (connect unhides it briefly).
    await desktop("hide");
  }

  /**
   * Moves playback to this Mac. It's only a device while the desktop app runs, so start that first.
   * @param {Context} cx
   */
  async toThisComputer(cx) {
    /** @returns {Promise<{ id: string, name: string, type: string } | null>} */
    const find = async () => ((await api(cx, "GET", "/me/player/devices"))?.devices ?? []).find(isThisComputer) ?? null;
    const device = await find() ?? await launchDesktop(cx, find);
    if (!device) { throw new Error("Spotify started, but this computer didn't come online. Try again."); }
    await transfer(cx, device.id);
  }

  /** @param {Context} cx */
  drain(cx) {
    if (this.sending) { return; }
    this.sending = true;
    cx.spawn(async cx => {
      while (this.requests.length) {
        const request = this.requests.shift();
        this.pressed = request.button;
        cx.notify();
        try { await request.send(cx); }
        catch (e) {
          // Undo a heart that didn't stick; a poll corrects everything else.
          if (request.command === "like" && this.player.track) { this.liked.delete(this.player.track.id); }
          if (isKind(e, "signin")) { openSettings(); }
          else {
            const pane = /** @type {{ settings?: string }} */ (e)?.settings;
            if (pane) { await exec("open", [pane]); }
            notify({ title: "Spotify", body: message(e), level: "warning", timeout: 15000 });
          }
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
    openOverlay({ mod: MOD, kind: "popup", props: { view: "devices", current: this.player.device ?? null }, width: 280, height: 340 });
  }

  /** Shows the track's album (or episode's show) in the Spotify desktop app. @param {Context} cx */
  openAlbum(cx) {
    const track = this.player.track;
    if (!track) { return; }
    cx.spawn(async (cx) => {
      try {
        // Opening a track URI starts playing it; an album URI only shows the page. A Sonos read has no album URI.
        const uri = track.albumUri ?? (await api(cx, "GET", `/tracks/${track.id.split(":").pop()}`))?.album?.uri;
        if (!uri) { throw new Error("Spotify didn't say which album this is."); }
        const result = await exec("open", ["-b", "com.spotify.client", uri]);
        if (result.code !== 0) { throw new Error("Could not open the Spotify desktop app."); }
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
    if (width === this.width) { return; }
    this.width = width;
    this.fitDock();
    cx.notify();
  }

  // The docked block's height follows the square art and Up next (left out, with its 8px gap, when empty).
  fitDock() {
    if (!this.dock || !this.width) { return; }
    const next = upNextHeight(this);
    const px = this.coverSize() + 144 + (next && next + 8);
    if (px !== this.dockPx) { this.dockPx = px; run("layout.resize", { id: this.dock, px }); }
  }

  /** @param {Context} cx */
  render(cx) {
    // herdr.d.ts types theme() loosely; its values are #rrggbb colors.
    const t = /** @type {Theme} */ (theme());
    if (this.settings) { return settingsView(this.settings, t, cx); }
    if (this.devices) { return devicesView(this.devices, t, cx); }
    if (this.playlists) { return playlistsView(this.playlists, t); }
    if (this.search) { return searchView(this.search, t); }
    if (this.details) { return detailsView(this.details, t); }
    if (this.upnext) { return upNextView(this.upnext, t); }
    return panel(this, t);
  }
}

/**
 * @typedef {[string, (string | number | boolean)?, string?]} Script
 * @typedef {{ send: (cx: Context) => Promise<unknown>, button?: string, script?: Script, upnp?: Script }} Built
 * @typedef {(v: SpotifySidebar, value?: string | number, track?: string) => Built | null} Builder
 */

/** The restricted device's name while one plays, else null. @param {SpotifySidebar} v */
const restrictedName = v => v.player.device?.restricted ? v.player.device.name : null;

/** @type {Record<string, Builder>} One per command; each shows its effect at once. */
const BUILDERS = {
  play(v) {
    v.optimistic({ playing: true });
    return { button: "toggle", send: cx => v.play(cx), script: ["play"] };
  },
  "play-uri"(v, value, track) {
    /** @type {{ context_uri: string, offset?: { uri: string } }} */
    const body = { context_uri: String(value) };
    if (track) { body.offset = { uri: track }; }
    if (v.room()) { v.sonosContext = body.context_uri; }
    v.optimistic({ playing: true });
    return { send: cx => v.play(cx, body), script: ["play-uri", body.context_uri, track] };
  },
  pause(v) {
    v.optimistic({ playing: false });
    return { button: "toggle", send: cx => api(cx, "PUT", "/me/player/pause"), script: ["pause"] };
  },
  next: () => ({ send: cx => api(cx, "POST", "/me/player/next"), script: ["next"] }),
  previous: () => ({ send: cx => api(cx, "POST", "/me/player/previous"), script: ["previous"] }),
  volume(v, value) {
    const level = Math.round(Number(value));
    v.player = { ...v.player, volume: level };
    v.volume.set_value(level);
    return { send: cx => api(cx, "PUT", "/me/player/volume", { query: { volume_percent: String(level) } }), script: ["volume", level] };
  },
  seek(v, value) {
    const seconds = Math.max(0, Number(value));
    if (v.clock) { v.clock = { ...v.clock, position: seconds, at: Date.now() }; }
    return {
      send: cx => api(cx, "PUT", "/me/player/seek", { query: { position_ms: String(Math.round(seconds * 1000)) } }),
      script: ["seek", seconds.toFixed(1)],
    };
  },
  shuffle(v) {
    const on = !v.player.shuffle;
    v.player = { ...v.player, shuffle: on };
    return { send: cx => api(cx, "PUT", "/me/player/shuffle", { query: { state: String(on) } }), script: ["shuffle", on],
      upnp: ["playmode", playMode(on, v.player.repeat ?? "off")] };
  },
  repeat(v) {
    // The desktop app's repeat is on/off only, so a restricted device skips "this track".
    let mode = nextRepeat(v.player.repeat);
    if (restrictedName(v) !== null && mode === "track") { mode = "off"; }
    v.player = { ...v.player, repeat: mode };
    return { send: cx => api(cx, "PUT", "/me/player/repeat", { query: { state: mode } }), script: ["repeat", mode !== "off"],
      upnp: ["playmode", playMode(Boolean(v.player.shuffle), mode)] };
  },
  like(v) {
    const uri = v.player.track?.id;
    const liked = uri ? v.liked.get(uri) : null;
    if (!uri || liked == null) { return null; }
    v.liked.set(uri, !liked);
    return { send: cx => api(cx, liked ? "DELETE" : "PUT", "/me/library", { query: { uris: uri } }) };
  },
  skip(v, value) {
    // Up next: there's no "jump to queue item" call, so press Next that many times (at most 20).
    const times = Math.max(1, Math.round(Number(value)));
    const restricted = restrictedName(v) !== null;
    /** @param {Context} cx */
    const next = cx => restricted ? restrictedSend("next") : api(cx, "POST", "/me/player/next");
    // A Sonos room jumps straight to that queue entry.
    return { send: async cx => { for (let i = 0; i < Math.min(20, times); i++) { await next(cx); } }, upnp: ["skip", times] };
  },
  "this-computer": v => ({ send: async cx => {
    const handoff = await leaveSonos();
    await v.toThisComputer(cx);
    await resumeHandoff(cx, handoff);
  } }),
  connect(v, value) {
    v.connecting = String(value);
    return { send: async cx => {
      const handoff = await leaveSonos();
      await v.connectViaApp(cx, String(value));
      await resumeHandoff(cx, handoff);
    } };
  },
};
