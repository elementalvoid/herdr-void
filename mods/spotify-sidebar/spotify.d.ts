// Shapes shared by main.js and views.js, referenced from JSDoc as import("./spotify").X.

/** What macos.jxa `state` reports about the current track. */
export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  art?: string;
  /** Seconds. */
  duration?: number;
  /** Seconds into the track when `observed` was taken. */
  position?: number;
}

/** The player as the panel draws it: a `state` reply, or an error in its place. */
export interface Player {
  running?: boolean;
  playing?: boolean;
  paused?: boolean;
  volume?: number;
  track?: Track | null;
  /** Date.now() when the helper read the state. */
  observed?: number;
  error?: string;
}

/** A Play/Pause press the panel shows before Spotify confirms it. */
export interface PlayIntent {
  playing: boolean;
  track?: string;
  retried?: boolean;
}

/** One helper command waiting in the send queue. */
export interface Request {
  command: string;
  /** The control drawn as pressed while it sends. */
  button: string;
  args: string[];
  intent: PlayIntent | null;
}

/** A pinned playlist, as saved in data/spotify-sidebar/playlists.json. */
export interface Pin {
  id: string;
  name: string;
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
