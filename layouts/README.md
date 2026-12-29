# void layout

`void.json` is my everyday Herdr layout. It's Herdr's default `main` layout (version 0.1.21) with my own sidebar, tab bar and pane header mods, a Spotify player in the sidebar, Nord themes and two invisible helper mods.

The settings screen shows the shipped `main` preview (`mods/sheet-tabs/preview.svg`), since the shape is the same.

## What's on screen

Left to right:

- **Sidebar** (`sidebar`, 268 px, 44–480 px, not drag-resizable; `cmd-b` toggles it):
  - `sidebar-top` (46 px, drags the window): `void-side` with `part: "top"`. The macOS window buttons sit over it at `[12, 16]`.
  - `sidebar-lists`: Spaces (`void-side`, `part: "spaces"`) over Agents (`void-side`, `part: "agents"`, hidden by default), split by a 1 px `border` divider that turns `accent` on hover and drag. Each list is at least 90 px.
  - `spotify-player-side` (326 px): `spotify-sidebar` with `props.block` set to its own id, so the player resizes its block to fit.
  - `sidebar-footer` (32 px): `void-side` with `part: "foot"`.
- **Work column**:
  - `tabs` (46 px, drags the window): `void-tabs`.
  - `sheet`: the active tab's panes on a rounded card (11 px corners cut against `chrome`), with an 8 px right margin and an 8 px bottom strip. Pane header: `sheet-pane-middle-paste`, 32 px, always shown, painted with the program's background. Panes have a 1 px `background` border, an `accent` focus line (not on a lone or zoomed pane), a 1 px gap and a 0.15 veil on unfocused panes.
  - `panel` (368 px, 280–900 px, hidden by default): a stack of Herdr's `files` and `changes` mods, both `bare`.
- **Hidden helpers** (0 px blocks): `last-space` (space toggle and going back on close) and `gcal`.

Root: `chrome` background, terminal padding `[6, 18]`, no system title bar, toasts drawn by `void-toast`.

## Differences from `main`

| Block | `main` | `void` |
|---|---|---|
| Sidebar parts | `sheet-side` | `void-side` |
| Agents list | shown | hidden |
| Sidebar bottom | — | `spotify-sidebar` |
| Tab bar | `sheet-tabs` | `void-tabs` |
| Pane header | `sheet-pane` | `sheet-pane-middle-paste`, `reveal: "always"` |
| Extra blocks | — | `last-space`, `gcal` (0 px) |
| Theme | settings | `nord-light` / `nord-dark`, following the system |
| Toasts | `toast` | `void-toast` |

## Options

Settings → Look shows the same options as `main`: **Pane gaps** (off, 4, 8, 12), **Sidebar button** (fold to rail, hide), **Space marks** (color, letter) and **Helpers** (show, folded). My choices are saved in `settings.json` under `layouts.void`.

## Needs

- Mods from this repo: `void-side`, `void-tabs`, `sheet-pane-middle-paste`, `spotify-sidebar`, `last-space`, `void-toast`. `void-peek` is the title bar of `void-side`'s helper-terminal windows.
- Themes: `themes/nord-dark.json`, `themes/nord-light.json`.
- Herdr's shipped `files` and `changes`.
- `gcal` is local and not in this repo. Without it, its 0 px block is empty and `void-tabs`' Calendar button shows "0 of 0 meetings left today" and opens nothing.
- Keys for the helper mods are in `keys.json`: `cmd-l` / `cmd-shift-l` (`last-space`), `ctrl-cmd-p/←/→/↑/↓/l` (`spotify-sidebar`).

## Install

Copy `void.json` to `~/.config/herdr-app/layouts/`, the mods above to `~/.config/herdr-app/mods/` and the themes to `~/.config/herdr-app/themes/`. Then:

```sh
herdr-app do layout.switch '{"name":"void"}'
herdr-app status   # "errors": [] and no layouts/void.error
```

Each mod has its own README and RECIPE.
