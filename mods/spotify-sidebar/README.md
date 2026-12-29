# Spotify Sidebar

A Spotify player for the [Herdr](https://herdr.dev) sidebar. It shows the album cover, the song, where it plays from, the volume and what's up next. Dialogs let you browse playlists, search, look at song details and the queue, and choose where it plays, including Sonos rooms over your network.

<img src="preview.png" alt="Spotify Sidebar" width="258">

macOS only. It controls Spotify through the Spotify Web API with your own Spotify app, so it needs **Spotify Premium**.

## Features

- **Cover and controls**: a full-width album cover. Hover it for previous, play/pause and next, plus shuffle, repeat (off, all, one), Like, settings, Song details and Open album in Spotify.
- **Now playing**: "Title — Artist" scrolls while the pointer is over the panel. Below it are the elapsed time, a progress bar you can click or drag to seek, and the playlist or album it plays from.
- **Volume** slider, and the **next three songs** (click one to skip to it).
- **Playlists**: your playlists with a filter; the one playing is highlighted. Paste a playlist link to pin it. Pins cover Spotify-made playlists (Discover Weekly, Daily Mixes), which Spotify's API leaves out of your list.
- **Search**: songs, albums and playlists. Before you type, it suggests recently played songs, your top songs and picks based on artists you listen to.
- **Song details**: the album with its tracklist and release date, the copyright, and the artist's other albums and singles. Click any of them to play it.
- **Up next**: the whole queue. On a Sonos room you can also move songs up or down, play one next, or remove it.
- **Queue and Like buttons** in Search, Song details and Up next: "+ Queue" (and "Play next" on Sonos), and a heart to save songs and albums.
- **Play on**: Spotify devices, "This computer" (starts the desktop app hidden if needed), Spotify Connect speakers on your network, and Sonos rooms.
- **Sonos**: pick a room and the sidebar controls it directly over your network (UPnP). It plays through the Spotify account linked in the Sonos app, without the Spotify desktop app. Picking another device moves the song and the queue back to Spotify.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/spotify-sidebar`.
2. Add a block to a personal layout's sidebar column (clone a shipped layout first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`):

   ```json
   { "id": "spotify-player-side", "type": "block",
     "content": { "mod": "spotify-sidebar", "props": { "block": "spotify-player-side" } } }
   ```

   With `props.block` set to the block's own `id`, the block resizes to fit the panel as the sidebar's width changes.
3. Optional: merge this folder's `keys.json` into `~/.config/herdr-app/keys.json` for the keys below.
4. Check it: `herdr-app check ~/.config/herdr-app/mods/spotify-sidebar`.

## Set up your Spotify app

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
   - Redirect URI: `http://127.0.0.1:43117/callback`
   - Enable **Web API**.
2. Click the cover (or run **Spotify settings** from the palette), paste the app's **Client ID**, and **Sign in**. **Copy link** gives you the sign-in URL to open in another browser profile.

There's no client secret: sign-in uses PKCE. Tokens are kept in the macOS Keychain (service `herdr-spotify-sidebar`). Only the app's owner and up to 5 users added on the app's User Management page can sign in.

## Keys and commands

From `keys.json`:

| Key | Action |
|---|---|
| `ctrl-cmd-p` | Play / pause |
| `ctrl-cmd-←` / `ctrl-cmd-→` | Previous / next |
| `ctrl-cmd-↑` / `ctrl-cmd-↓` | Volume up / down 2% |
| `ctrl-cmd-l` | Like / unlike the playing song |

The command palette has **Spotify settings**, **playlists**, **search**, **song details** and **queue**. Every mod command can be bound in `keys.json` as `spotify-sidebar.<command>`: `toggle`, `play`, `pause`, `previous`, `next`, `louder`, `quieter`, `like`, `shuffle`, `repeat`, `settings`, `playlists`, `search`, `details`, `queue`.

## Permissions

- **Automation** (Herdr controlling Spotify): needed when a restricted device other than a Sonos room plays, since those commands go through the desktop app.
- **Accessibility** for Herdr: needed only to connect to Spotify Connect speakers listed under "On this network". The sidebar picks them in the desktop app's device menu. It launches Spotify with `--force-renderer-accessibility` for this.

When one is missing, the sidebar opens that pane of System Settings → Privacy & Security.

## What it runs and reaches

The sidebar does not reach anything beyond what's listed here.

- **Programs**: `osascript` (`desktop.jxa`, for the desktop app), `curl`, `dns-sd`, `security`, `scutil`, `hostname`, `open`, `pgrep`, `ps`, `sh`, `nc`, `pkill`.
- **Network**: `api.spotify.com`, `accounts.spotify.com`, `i.scdn.co` (cover art). On your LAN: Sonos speakers on port 1400, and a read-only `getInfo` request to each Spotify Connect device it finds.
- **Files**: `~/.config/herdr-app/data/spotify-sidebar/config.json` (Client ID, pins) and a cover art cache in `data/spotify-sidebar/art/` (the current and next song's covers).

## Limits

- **Restricted devices**: Spotify's API refuses to control restricted devices other than Sonos rooms. The sidebar sends those commands through the Spotify desktop app instead, so the app must be running. Adding to the queue doesn't work on them.
- **Spotify Connect queue**: the Web API can't reorder or remove songs, so Up next is read-only off Sonos. Skipping to a queued song presses Next once per song.
- **Spotify's request limits** aren't published and are shared across your developer account. If Spotify reports the quota exceeded, the sidebar stops calling it until the mod reloads.
- Since February 2026, Spotify hides popularity, follower counts and top tracks from personal apps, so Song details doesn't show them.

## Development

- `RECIPE.md` describes every view, behavior and API call in detail. Read it before changing anything.
- Tests: `node player.test.mjs` and `node results.test.mjs`.

## Credits

The starting point and inspiration for this mod was [spotify-mini](https://github.com/stefanoginella/herdr-powertools/tree/main/packages/spotify-mini) from Herdr Power Tools. It has been mostly rewritten since. Some of its code is still here: the key labels, the playback clock, the marquee and a few icons. Its MIT notice is kept in [`LICENSE`](LICENSE).

## License

MIT. See [`LICENSE`](LICENSE).
