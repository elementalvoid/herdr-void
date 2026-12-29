# Sheet pane header (middle-click paste)

The pane header for the `void` layout. A clone of Herdr's shipped `sheet-pane` mod (0.1.21) that adds middle-click paste: Herdr on macOS has none of its own.

## Features

- Same header as `sheet-pane`: program icon, name, zoom pill, folder and branch, status, and split/zoom/close buttons on hover.
- **Middle-click in the focused pane pastes** the clipboard into it (`terminal.paste`). Anywhere in the pane, not just the header.
- Middle-click on an unfocused pane does nothing.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/sheet-pane-middle-paste`.
2. Use it as the pane header of a tab block (in this repo, `layouts/void.json`):

   ```json
   "pane": {
     "header": { "content": { "mod": "sheet-pane-middle-paste" },
                 "reveal": "always", "height": 32, "program_background": true }
   }
   ```

   The header must show on every pane (`reveal: "always"`) for paste to find the right pane.
3. `herdr-app check ~/.config/herdr-app/mods/sheet-pane-middle-paste`

## Keys and commands

Middle mouse button: `terminal.paste` into the focused pane. No `keys.json` entries.

## What it runs and reaches

Nothing. It uses the shipped `mods/pane/*.svg` and `mods/workspace-chrome/spinner.svg` icons.

## Differences from `sheet-pane`

- Adds a window-wide middle-button release handler on every header. The focused pane's header pastes when the pointer is inside its pane.
- `mod.json` title: "Sheet pane header (middle-click paste)".

## Development

See `RECIPE.md`.
