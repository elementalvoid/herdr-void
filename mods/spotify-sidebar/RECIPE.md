# Spotify Sidebar

A Spotify player docked at the bottom of the sidebar. A full-width square album cover sits on top. Under it are one line with the song and artist, a thin progress bar, the playlist it plays from, a volume slider, the next three songs, and a row of three icons: Playlists, Search, and where it plays. Hovering the cover shows the transport controls over it. Everything goes through the Spotify Web API with your own Spotify app, except on a Sonos room: the panel then reads and controls the speaker over the LAN (UPnP), and plays what you pick through the Spotify account linked in the Sonos app, with the Spotify desktop app closed.

![Spotify Sidebar](preview.png)

## What you see

Top to bottom, in a column with 10 px side padding, 10 px top padding and 8 px gaps, on the theme's `chrome` background:

1. **Cover**: a square as wide as the panel less 20 px, with 6 px rounded corners. With nothing playing, before the first art loads, or when a download fails, it shows `record.svg`. On a song change the last cover stays until the new one is saved (a Sonos serves art per song, about 0.5 s each), so it never flashes the sleeve. Signed out, clicking it opens settings; signed in, clicking it does nothing.
2. **Track line**: "Title — Artist" in 12 px semibold `foreground`. It scrolls (marquee) only while the pointer is over the panel. The elapsed time sits to the right in 11 px `muted` monospace (the terminal font, JetBrains Mono by default). Under the line is a 3 px progress bar (`border` track, `accent` fill) with a 12 px tall click area. With no track, the line shows the status instead ("Press play to resume", or an error) in `muted`.
3. **from <playlist>**: 11 px `dim`, always 14 px tall. It shows the playlist's name, or the album's name for an album. Liked Songs has no readable name, so the line stays empty.
4. **Volume**: a 13 px speaker icon and a slider. The track is 3 px, filled in `muted`, with a 10 px `muted` thumb that shows only while the row is hovered or the slider dragged (it stays in place, transparent, since it's what drags). The row is 20 px. Its tooltip shows "Volume N%".
5. **Up next**: an 11 px `dim` "Up next" label, then one 20 px row per queued song (up to three) of "Title — Artist" in 12 px `muted`. Each row has a `hover` background and the tooltip "Skip to this song". It reads "Nothing queued" (one row) when the queue is empty. With nothing playing the section (and its gap) is left out. The docked block resizes to fit.
6. **Toolbar**, 22 px: three 22 px icon buttons (Playlists, Search, and a device icon: computer, phone, or speaker), then the hovered icon's name in 12 px `foreground` ("Playlists", "Search", or the device name, e.g. "This computer" or "Office").

**Over the cover on hover**: a `#0000008c` scrim. In the middle: previous and next (36 px) around play/pause (a 46 px white circle with a black glyph). Top center: Open album in Spotify (`open.svg`), which runs `open -b com.spotify.client <album URI>` (a show for episodes) in the desktop app (macOS, with a track). Not the track URI: opening that starts playing it. On a Sonos room the album URI comes from `GET /tracks/<id>`. Corners: settings top-left, Like top-right, shuffle bottom-left, repeat bottom-right (30 px each). Glyphs are white whatever the theme; Like, shuffle and repeat turn `#1ed760` when on. Repeat's glyph has a "1" in "this track" mode.

**Dialogs**: these are the same mod opened as overlays.
- **Spotify settings** (440×400): Client ID field, the redirect URI with Copy, and Account (Sign in / Copy link / Sign out).
- **Playlists** (380×480): a filter field and up to 200 of your playlists, each with a colored tile, the owner and the track count. The one playing is in `accent`. A 30 px pin button (`pin.svg`) sits right of the filter. It lights up in `accent` when the filter holds a playlist link (`open.spotify.com/[intl-xx/]playlist/<id>` or `spotify:playlist:<id>`). The button or Enter pins it: the name comes from `GET /playlists/<id>?fields=name` ("Pinned playlist" if Spotify refuses), saved in `config.json` as `pinned: [{ uri, name }]`. Pins list first, with owner "Pinned" and an `accent` pin icon that unpins. They exist because `/me/playlists` leaves out Spotify-owned playlists (Discover Weekly, Release Radar, Daily Mixes) even when you follow them. Their tracks can't be read (`/items` 404), but `PUT /me/player/play` with their URI plays them (tested).
- **Search** (420×520): a field and sections for Songs, Albums and Playlists (5 each), each headed by an icon. Songs have a "+ Queue" button. Before typing it shows suggestions: "Recently played" (5 songs), "Your top songs" (5, last 4 weeks), and "For fans of <artist>" for 3 random artists of your top 10 (their own albums, up to 3, and 2 playlists from searching their name). Each item shows once. Suggestions are cached for 10 minutes across openings; a failed load isn't cached. A 403 (a sign-in from before the history scopes) shows "Sign in again in Spotify settings…" under them.
- **Play on** (a 260×240 popup at the pointer): the list of devices.

Playlists and Search show the Spotify logo in their header.

## How it behaves

- **Reading the player**: it reads `GET /me/player` when a poll is due: every 5 s while playing (and 0.6 s after the song should end), every 30 s while paused or with no device, every 30 s signed out, every 10 s after an error. It also reads at once when Herdr becomes the active window, when the pointer reaches the panel (unless it read in the last 3 s), and 0.6 s after any press. It never polls while the window is hidden. The checks behind this run every second and cost no requests.
- **Clock**: the elapsed time advances locally. It re-anchors only when Spotify moved by more than 1.5 s, so the time never stalls or jumps. It redraws just after each whole second.
- **Presses**: they go into a queue and are sent one at a time; repeated volume changes replace an unsent one. Play/pause shows at once (optimistic). Errors appear as toasts, and a 403 includes Spotify's own text and reason code.
- **Like**: a filled green heart means the song is in Liked Songs. The state is read once per song (`/me/library/contains`). Clicking saves or removes it (`PUT`/`DELETE /me/library`).
- **Shuffle**: on or off. **Repeat**: cycles off → playlist/album → this track.
- **Seek**: click the progress bar, or drag along it: the bar and the time follow the pointer (even outside the bar, held at either end) and the seek is sent once on release. While the bar is hovered or dragged, a 10 px `accent` dot (like the volume thumb) sits on the end of the fill. The drag uses `on_window_mouse_move` / `on_window_mouse_up`; released outside the window, it's dropped on the next move without the button held.
- **Volume keys**: louder and quieter step 2 % from an even level.
- **No active device**: Play starts on the active device, else this computer, else the first device. If no device is online, it launches the desktop app hidden (`open -g -j`) and waits up to 10 s for it to appear.
- **Sonos room**: the room is kept in `shared("spotify-sidebar.sonos")` (it survives restarts). It's set by picking the room in the device picker, or by a poll finding Spotify Connect playing on a restricted device named like a Sonos room. While it's set, nothing reads `/me/player`:
  - Reading (`sonosRead`): `GetTransportInfo`, `GetPositionInfo`, `GetTransportSettings`, `GroupRenderingControl GetGroupVolume` and `GetMediaInfo`, at once, from the room's group coordinator. The track is the DIDL in `TrackMetaData` (fields escaped twice). Its id is the `spotify:track:` URI decoded from `TrackURI` (`x-sonos-spotify:spotify%3atrack%3a…`), so Like still works through the API. The art is the speaker's `/getaa?…` path on port 1400, saved as `art/sonos-<16 hex>.jpg`. The "from" line shows what the sidebar last started there, while the room plays its queue (`CurrentURI` `x-rincon-queue:`).
  - Transport, seek and group volume go over UPnP. Shuffle and repeat go together as `SetPlayMode` (`NORMAL`, `REPEAT_ALL`, `REPEAT_ONE`, `SHUFFLE_NOREPEAT`, `SHUFFLE`, `SHUFFLE_REPEAT_ONE`); Sonos honors it on its queue but ignores it on a Connect session.
  - Playing a playlist, album or song (`play-uri`): `RemoveAllTracksFromQueue`, `AddURIToQueue`, `SetAVTransportURI x-rincon-queue:<coordinator uuid>#0`, then `Seek TRACK_NR` to the picked song (looked up in the first 500 queue entries) and `Play`. Queue items are `x-rincon-cpcontainer:<prefix>spotify%3a<kind>%3a<id>?sid=12&flags=8300&sn=<n>` (prefix `1006206c` playlist, `1004206c` album) or `x-sonos-spotify:spotify%3atrack%3a<id>?sid=12&flags=8224&sn=<n>`, with DIDL whose `desc` is `SA_RINCON3079_X_#Svc3079-0-Token` (3079 = Spotify's sid 12 × 256 + 7, the same for everyone). `sn` is the household's own number for its Spotify account and no UPnP call lists it, so `AddURIToQueue` tries the last one that worked, then 1–12. Without Spotify linked in the Sonos app every try fails with UPnP error 800, and the toast says to link it. Only songs, albums and playlists can be queued this way, which is all the Playlists and Search dialogs offer.
  - This leaves Spotify Connect: Spotify no longer sees the room's playback. Picking another device in the picker (or "This computer", or a LAN device) pauses the room and forgets it.
- **Restricted device that isn't a Sonos room**: the API answers 403 "Restricted device" whatever the scopes, so transport, volume, shuffle, repeat (on/off only) and playing a playlist, album or song go to the desktop app through `desktop.jxa`. After playing something, Spotify's window is hidden (like ⌘H) unless Spotify was the app in use, because Spotify puts its window on top without activating itself. Like still uses the API. Adding to the queue fails with Spotify's error.
- **Up next**: read from `/me/player/queue` only when the song, the context or shuffle changes, and after "+ Queue". Clicking row *n* presses Next *n* times. On a Sonos room it's the next three entries of the room's queue (`ContentDirectory Browse Q:0`), empty while not playing the queue (turning shuffle on reorders the queue itself, so it stays right), and clicking row *n* jumps straight to that entry (`Seek TRACK_NR`).
- **This computer**: a device of type Computer whose name matches `scutil --get ComputerName`, `LocalHostName` or `hostname -s` is shown as "This computer". With the desktop app closed this Mac isn't in the device list, so the picker adds a "This computer" row. Picking it closes the picker and asks the panel (`spotify-sidebar.this-computer`), because Spotify taking the front closes the popup and cancels its tasks. The panel launches the app (`open -g -j`), hides its window for 10 s in the background (`desktop.jxa hide`, since a cold start shows it anyway; not awaited), waits up to 20 s for this computer to come online, then moves playback there. Meanwhile the device icon is a spinning `spinner.svg` (copied from Herdr's `workspace-chrome`, theme `working` color, `.spin(900)`) with "Moving to this computer…" beside it. A device row in the picker shows the same spinner while moving. Playing with no device online launches the app the same way. The Web API is only a remote: audio on this Mac always needs the desktop app.
- **On this network** (device picker): Spotify Connect devices on the LAN that aren't in the Web API's list (Sonos rooms, Echos, TVs, an ecobee), under Spotify's devices with their model ("Office · Sonos Five"), dimmed. The heading says "via the Spotify app" and shows a spinner while scanning. Most are missing from the Web API because no account is logged into them, not because they're restricted, and only Spotify's own apps can log one in (ZeroConf `addUser` with a token from Spotify's Connect token exchange, which answers "client_id: not allowed" to third-party apps, tested). So picking one closes the picker and the panel (`spotify-sidebar.connect`, name in `shared("spotify-sidebar.connect")`) picks it in the desktop app's own device menu through the Accessibility API (`desktop.jxa connect`), then waits up to 15 s for `/me/player` to name it. Meanwhile the toolbar shows the spinner and "Connecting Office…". Devices already in Spotify's list (by name) and Sonos rooms aren't repeated. The scan is kept for the next time the picker opens, which shows it at once and scans again.
- **Sonos** (device picker): every Sonos room, from discovery, under the heading "Sonos · over the network". The picked room is accent-colored, and Spotify's own active device is then not. Picking a room pauses the room being left (if any), sets the room and refreshes; Spotify keeps playing wherever it was.
- **Connecting through the desktop app** (`desktop.jxa connect <name>`):
  - Spotify's web UI is in the accessibility tree only when the app runs with `--force-renderer-accessibility` (`AXManualAccessibility` is refused, tested), so every launch passes it. An app started without it is restarted, unless it's playing on this computer (then the toast asks you to quit it).
  - The tree has ~5,500 elements: walking it over System Events takes minutes, the AX C API from JXA (`AXUIElementCopyAttributeValue`) about 2 s.
  - A hidden app doesn't act on presses (tested), so a hidden Spotify is unhidden without activating (the front app stays in front), then hidden again.
  - It waits up to 15 s for "Connect to a device" to appear (just after a cold start or an unhide, the tree is empty for a few seconds; a single look answered `noui`, tested), presses it, polls up to 10 s for a button named exactly like the device (so "Family Room" never picks the Cast speaker "Family Room speaker"), presses it, and closes the panel with the toggle (found again: the UI re-renders while devices load and a stale element ignores presses).
  - Both waits are deadlines, not try counts: a search that finds nothing walks the whole tree (~1 s). A device the menu doesn't list fails in ~13 s; a listed one connects in ~3 s, cold or warm.
  - Answers: `ok`, `notlisted` (the app's menu doesn't show it: Family Room and the Echos weren't listed in testing), `noaccess` (Herdr lacks Accessibility permission), `noui`.
  - Picking "This computer" this way does nothing while hidden (tested); it isn't needed, since this Mac has a Web API id.
- **Toolbar name after a click**: opening a popup under the pointer swallows the hover-out, so clicking a toolbar icon clears its name.
- **Toolbar names**: the icons never move. Only the label after them changes, and it clears when the pointer leaves the icons.
- **Agent statuses**: the mod doesn't read Herdr agents, so working, blocked, done and idle don't affect it.

## Built from

- **Layout**: a block in the sidebar column, e.g. `{ "id": "spotify-player-side", "type": "block", "content": { "mod": "spotify-sidebar", "props": { "block": "spotify-player-side" } } }`. With `props.block` set, the mod resizes that block to the cover side + 152 + 78 px (`layout.resize`) whenever its width changes.
- **Files**:
  - `main.js`: the View. It holds the player state, the poll loop, the command queue and the cover download, and picks a dialog view from `props().view`: `settings`, `devices`, `playlists` or `search`.
  - `views.js`: the panel.
  - `web.js`: sign-in, tokens and `api()`.
  - `results.js`: pure mapping of search answers and suggestions to Search rows (`toResults`, `toHome`), tested by `results.test.mjs`.
  - `player.js`: pure mapping of `/me/player`, the repeat cycle, device choice, Sonos parsing and building (topology, a room's player, its queue, PlayMode, `AddURIToQueue` items), and Spotify Connect ZeroConf parsing (`connectServices`, `connectDevice`). `player.test.mjs` tests it with `node`, using answers captured from a Sonos Five.
  - `sonos.js`: Sonos discovery, reads and UPnP commands. Discovery runs `dns-sd -Z _sonos._tcp` for 2 s (it never exits by itself), then asks the first speaker that answers for `ZoneGroupTopology GetZoneGroupState`: every room, its coordinator's IP and UUID. That map is cached; it is rebuilt when a room is missing or the picker is stale (at most once a minute) or a command fails.
  - `connect.js`: the LAN scan for the picker. One 2 s `dns-sd -Z _spotify-connect._tcp` browse gives each device's host, port (SRV) and path (TXT `CPath`); then `GET <path>?action=getInfo` on all of them at once with `curl -4` (an ecobee drops IPv6). The name is `remoteName`, else `aliases[0].name`, else brand and model.
  - `settings.js`, `devices.js`, `playlists.js`, `search.js`: the dialogs.
  - `desktop.jxa`: desktop-app commands, and `connect` (the device menu over the Accessibility API).
  - `display.js`: the cover path and marquee math.
  - `shortcut.js`: key labels, copied from Herdr's sheet-side (stroke parsing split out; same output).
  - `spinner.svg`: copied from Herdr's `workspace-chrome`.
  - `_typos.toml`: lets "UPnP" through the spell checker.
- **Commands in `main.js`**: `onCommand()` routes mod commands; `control()` resolves key-style ones (louder/quieter/toggle), and each command's request comes from the `BUILDERS` table (its Web API call, its optimistic change, the `script` sent to the desktop app while a restricted device plays, and the `upnp` command sent to a Sonos room, which defaults to `script`).
- **Lint**: clean under pi-lens's Biome config, its ast-grep rules, oxlint and typos. Built-in imports stay bare (`"os"`, `"crypto"`, `"buffer"`, `"fs/promises"`) because Herdr's runtime rejects `node:` names (`cannot resolve module node:os`, tested); the files say so in their suppressions.
- **Spotify app**: you create it at developer.spotify.com/dashboard, with the redirect URI `http://127.0.0.1:43117/callback` and the Web API enabled. The Client ID goes in the settings dialog, which saves it to `data/spotify-sidebar/config.json`. There is no client secret.
- **Sign-in**: PKCE. The scopes are `user-read-playback-state`, `user-modify-playback-state`, `user-library-read`, `user-library-modify`, `playlist-read-private`, `playlist-read-collaborative`, `user-read-recently-played` and `user-top-read` (the last two for Search's suggestions). The callback is caught by `sh` + `nc -l 127.0.0.1 43117` (looping past stray connections, up to 5 min). The browser opens with `open`; Copy link puts the URL on the clipboard for another profile. Tokens are stored in the Keychain with `security` (service `herdr-spotify-sidebar`, account = Client ID) and refreshed 60 s before expiry.
- **Errors in `api()`**:
  - 401: refresh once, then sign out.
  - 429 with `QUOTA_EXCEEDED`: stop calling until the mod reloads.
  - Any other 429: back off 2/4/8 s.
  - 404 with no device: reported as "no active device".
- **Talking between copies**: dialogs never act on the player. They call `run("spotify-sidebar.<command>")`:
  - `play-picked`, after leaving `{ uri, track?, at }` in `shared("spotify-sidebar.play")`;
  - `refresh`;
  - `queue-changed`.

  The panel handles these in its `nextCommand()` loop. `shared("spotify-sidebar.auth")` is bumped on sign-in or out so the settings dialog re-reads the account.
- **Mod commands**: `toggle`, `play`, `pause`, `previous`, `next`, `louder`, `quieter`, `like`, `shuffle`, `repeat`, `settings`, `playlists`, `search`. `mod.json` adds Spotify settings, Spotify playlists and Spotify search to the command palette. `keys.json` binds ctrl-cmd-P/←/→/↑/↓/L.
- **Programs it runs**: `osascript` (`desktop.jxa`), `curl` (cover art, kept to the current cover only; Sonos SOAP calls; ZeroConf getInfo), `dns-sd`, `security`, `scutil`, `hostname`, `open`, `sh`, `nc` and `pkill`.
- **Network**: `api.spotify.com`, `accounts.spotify.com`, `i.scdn.co`; Sonos speakers on the LAN at port 1400 (mDNS to find them); every Spotify Connect device's ZeroConf `getInfo` (read-only; never `addUser`).
- **Files it writes**: `data/spotify-sidebar/config.json` and `data/spotify-sidebar/art/<40 hex>.jpg` (or `sonos-<16 hex>.jpg`).
- **Art**: one-color 24×24 stroke SVGs drawn with `svg()` (tinted), plus `record.svg` and `spotify-logo.svg`.

## Watch out

- **macOS only**: the Keychain, `osascript`, `scutil` and `open -b com.spotify.client` all assume macOS.
- **Never start work from `render()`**: `cx.notify()` there throws, and tasks spawned from a render-time task can be dropped, leaving the send queue stuck as busy. Handle cross-copy requests through mod commands.
- **`shared()` returns a fresh object on every read**, so compare values (such as `at`), never identity.
- **`fetch()` gives text only and no headers**: images need `curl`, and `Retry-After` can't be read.
- **Sonos and other restricted devices**: they report `is_restricted: true` and `id: null`, and are missing from `/me/player/devices`. `app-remote-control` and `streaming` don't change that (tested). The desktop-app fallback only works while the desktop app is running. Sonos rooms are matched by name to the coordinator's room name; a group Spotify names differently won't match and falls back to the desktop app.
- **A Sonos room playing its own queue is invisible to Spotify**: the Web API doesn't report it, so the sidebar reads the room itself until another device is picked. A Connect session started on that room from a phone still reads and controls fine, but has no queue to show in Up next.
- **Two Spotify accounts linked in Sonos**: the `sn` probe takes the lowest number that works, which may be the other account.
- **The Spotify window**: `play track` brings it up without activating it, so handing focus back does nothing; hide it instead.
- **A device that just came online isn't ready**: for about 4 s after it's listed, `PUT /me/player` answers 204 and does nothing (tested twice after a cold start). `transfer()` in `devices.js` therefore re-sends every second until `/me/player` reports the device (up to 15 s). The picker, "This computer" and Play with no active device all go through it, and the picker only closes and refreshes once the move shows.
- **Moving a long-paused Sonos session to this Mac answered HTTP 500** in testing (every path: Web API and the app; with or without the launch flag). It worked minutes after the session started. `transfer()` reports it as "Spotify is having trouble (500)".
- **Spotify's quotas are unpublished** and shared across your developer account.
- **Personal-tier apps**: only the app owner and up to 5 users on the app's User Management page can sign in, and controlling playback needs Premium.
- **`security add-generic-password -w <json>`** puts the tokens on a command line for a moment. That adds no exposure: only same-user processes can see it, and they can already read the item with `security find-generic-password -w`.
- **Up next skips** cost one request (or one desktop-app command) per song skipped, except on a Sonos queue (one seek).
- **Search and playlist rows** use icons and colored tiles, not cover art, to avoid a download per row.

## Done when

- Biome (pi-lens config), ast-grep (pi-lens rules), oxlint and typos report nothing for the mod.

- `herdr-app check mods/spotify-sidebar` passes and `node mods/spotify-sidebar/player.test.mjs` prints `player.js ok`.
- After saving a Client ID and signing in, the settings dialog shows "Signed in as <name>".
- With music playing, the cover, track line, playlist name, Up next rows and device icon all match the Spotify app within 5 s.
- Hovering the cover shows the controls. Play/pause, next and Like act in the Spotify app, and the heart is filled for a liked song.
- Picking a playlist in Playlists, or a result in Search, starts it. "+ Queue" on a song shows up in Up next.
- With a Sonos room picked (or found playing over Connect), the panel shows its song, art and volume with the Spotify desktop app quit; pause, next, seek, volume, shuffle and repeat act on it; picking a playlist, album or song plays it there without the Spotify app; Up next shows the room's queue and clicking a row jumps to it.
- Picking another device in the picker pauses the Sonos room and the panel follows Spotify again.
- While paused, playback started from a phone shows in the panel when Herdr is focused or the panel is hovered, and within 30 s otherwise.
