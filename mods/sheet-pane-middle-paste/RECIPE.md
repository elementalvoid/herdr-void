# Sheet pane header (middle-click paste)

The strip across the top of each terminal pane: what runs there, its folder and branch, how the agent is doing, and split, zoom and close buttons on hover. Middle-clicking inside the focused pane pastes the clipboard into it, as on Linux. A clone of Herdr's shipped `sheet-pane` (0.1.21).

## What you see

One row per pane, 32px tall (set by the layout), padding 14px left and right, gap 8, text 12.5px. Background `background`, or nothing when the header paints the program's background (`program_background`); then all text colors switch to black or white, whichever contrasts more with that color. Left to right:

- **Program icon**, 14px, `foreground` when focused else `dim`; 60% opacity on unfocused panes (100% on a program background).
- **Name**, medium weight, max 260px, truncated; `foreground` when focused, else `muted`. The pane's own name, else the agent or shell name, else the terminal title (not a bare `t16` address), else the program name, else "terminal".
- **Zoom pill** when zoomed: 20px tall, padding 7, radius 6, `accent` + `24` alpha background (`38` on hover), 11px `accent` text, unzoom icon 12px, "Zoomed · N panes". Tooltip "Show all panes".
- **Folder** (home as `~`) and " · branch", `dim`, fills the rest, truncated.
- **Status:** `working` a 12px `spinner.svg` in `working`, spinning every 900 ms; `blocked` an 18px "Needs you" pill (10.5px semibold `blocked` on `blocked` + `26`); `done` a 7px `done` dot; `idle` nothing.
- **On hover:** four 14px icon buttons (padding 3, radius 4, `dim`, hover `hover` + `foreground`): split right, split down, zoom/unzoom, close.

## How it behaves

- **Click the header:** `pane.focus {pane}`.
- **Buttons:** `pane.split {direction: "right" | "down", pane}`, `pane.zoom {pane}`, `pane.close {pane}`. Clicks stop propagation so they don't also focus.
- **Zoom pill click:** `pane.zoom {pane}` (unzoom).
- **Middle-click paste:** on release of the middle button anywhere in the window, every shown header records its own bounds. The focused pane's header then picks the header nearest above the pointer in the same column. If that is itself, it runs `terminal.paste`. A middle-click on an unfocused pane, or outside any pane column, does nothing.
- Only the spinner moves.

## Built from

- **Files:** `mods/sheet-pane-middle-paste/main.js` (exported `View`), `mod.json` `{ "place": "none", "title": "Sheet pane header (middle-click paste)", "cloned_from": { "name": "sheet-pane", "version": "0.1.21" } }`.
- **Layout:** `layouts/void.json`, the `main` tab block's pane style: `"header": { "content": { "mod": "sheet-pane-middle-paste" }, "reveal": "always", "height": 32, "program_background": true }`.
- **Props** (from Herdr): `pane`, `terminal`. Live facts come from `panes()`: `title`, `name`, `program`, `cwd`, `branch`, `status`, `focused`, `zoomed`, `tab`, `program_background`.
- **`herdr` functions:** `panes`, `props`, `run`, `theme`, `home`.
- **Commands:** `pane.focus`, `pane.split`, `pane.zoom`, `pane.close`, `terminal.paste`.
- **Art:** shipped `mods/pane/{split-right,split-down,zoom,unzoom,close}.svg`, `mods/workspace-chrome/spinner.svg`.
- **Paste:** `.on_window_mouse_up("middle", …)` on the header row. A module-level `released` array (shared by all copies) collects `{pane, bounds}`, with bounds rebuilt from `e.position - e.local_position` and `e.bounds`. The focused copy defers with `cx.spawn` so the others push first, then `released.splice(0)` and `ownerAt(heads, x, y)`.
- No programs, network or files.

### Differences from the shipped `sheet-pane`

- The `released` array, `ownerAt`, and the `on_window_mouse_up("middle")` handler. Everything else is unchanged.

## Watch out

- **A header only knows its own bounds.** The pointer is usually in the terminal below, not on the header, so the focused header can't tell from its own box. It needs every header's box: hence the shared array and the deferred decision.
- **"Nearest header above the pointer in its column"** is the pane's. This assumes headers on top (`position: "top"`) and shown on every pane (`reveal: "always"`). With `reveal: "hover"` or bottom headers it picks the wrong pane or none.
- **Return early without `local_position` or `bounds`.**
- **The array must be module scope**, not instance state, so all copies share it; and spliced empty after each decision.
- `terminal.paste` pastes into the focused terminal, which is why only the focused header acts.
- Herdr on Linux and Windows already middle-pastes (PRIMARY or clipboard); there this would likely paste twice. Not tested there.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/sheet-pane-middle-paste` passes.
- In the `void` layout, each pane has the 32px header with name, folder and branch.
- With text on the clipboard, middle-clicking inside the focused pane's terminal pastes it once.
- In a split tab, middle-clicking the unfocused pane pastes nothing.
- Hovering a header shows split, zoom and close buttons, and they work.
