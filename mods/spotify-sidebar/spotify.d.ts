// Shapes shared by main.js and views.js, referenced from JSDoc as import("./spotify").X.

/** The playing item, from GET /me/player. */
export interface Track {
  /** Spotify URI: spotify:track:… or spotify:episode:… */
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** The album's (or show's) URI. Missing on a Sonos room. */
  albumUri?: string;
  art?: string;
  /** Seconds. */
  duration?: number;
  /** Seconds into the track when `observed` was taken. */
  position?: number;
}

/** The device playback is on. */
export interface Device {
  id: string;
  name: string;
  /** Computer, Smartphone, Speaker, … */
  type: string;
  supportsVolume: boolean;
  /** Spotify won't take commands for it from apps (Sonos and some speakers); its id is then null. */
  restricted: boolean;
  /** A Sonos room the sidebar reads and controls over UPnP (its id is `sonos:<room>`). */
  sonos?: boolean;
}

/** The player as the panel draws it: a GET /me/player answer, or an error in its place. */
export interface Player {
  /** A device is active. */
  running?: boolean;
  playing?: boolean;
  volume?: number;
  device?: Device;
  shuffle?: boolean;
  repeat?: "off" | "context" | "track";
  /** The playlist/album/… URI playback started from. */
  context?: string;
  track?: Track | null;
  /** Date.now() when the state was read. */
  observed?: number;
  error?: string;
  /** The error means signing in (again) is needed. */
  signin?: boolean;
}

/** One Web API command waiting in the send queue. */
export interface Request {
  /** Volume requests replace an unsent one. */
  command: string;
  /** The control drawn as pressed while it sends. */
  button: string;
  send: (cx: import("gpui-kit").Context) => Promise<unknown>;
}

/** Measurements for one scrolling label. */
export interface Marquee {
  text: string;
  generation: number;
  natural?: number;
  clip?: number;
  motion?: unknown;
}

/** The panel's playback clock: `position` seconds at Date.now() `at`, advancing while `playing`. */
export interface Clock {
  id: string;
  duration: number;
  position: number;
  at: number;
  playing: boolean;
}
