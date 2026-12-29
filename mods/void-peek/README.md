# Void peek

The bar on top of a peeked sub-agent in the `void` layout. It names the helper, shows its status and who started it, and has three buttons: go to the parent, send Esc to the helper, close. A clone of Herdr's shipped `peek` mod (0.1.21).

## Features

- Status glyph and word, program icon, helper name, "from <parent>".
- **↗ parent**: focuses the nearest ancestor that has a pane, then closes the peek.
- **⎋ esc**: sends Esc to the helper without leaving the peek.
- **✕** or Esc closes the peek. The helper keeps running.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/void-peek`.
2. Open it as the 30px top block of a dialog layout, with the terminal below it. In this repo, `void-side` does this when you click a helper row in its agents list:

   ```js
   openOverlay({ kind: "dialog", width: 0.8, height: 0.8, layout: { type: "column", children: [
     { type: "block", size: { px: 30 }, content: { mod: "void-peek", props: { terminal: address } } },
     { type: "block", content: { terminal: address } },
   ] } });
   ```

3. `herdr-app check ~/.config/herdr-app/mods/void-peek`

## Keys and commands

- Esc, while the bar has the keyboard (it takes it on open), closes the dialog. Click the terminal to type to the helper; Esc then goes to the helper.
- Runs `pane.focus` and `terminal.send_key`. No `keys.json` entries.

## What it runs and reaches

Nothing. No programs, network or files.

## Differences from `peek`

| | `peek` | `void-peek` |
|---|---|---|
| ↗ button | "↗ go to" its own pane, or "↗ keep" it as a tab in a space on its machine | "↗ parent": focuses the nearest ancestor with a pane; hidden if none |
| Esc button | none | "⎋ esc" sends Esc to the helper |
| Keyboard | doesn't take focus | takes focus on open (and again after 600 ms), Esc closes |
| Opened by | `terminal.peek`, terminal address links | `void-side`'s helper rows (a dialog, no tab switch) |

## Development

See `RECIPE.md`.
