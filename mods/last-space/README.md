# Last space

A [Herdr](https://herdr.dev) mod with two jobs. One key flips between two spaces you pick. When the space you're looking at closes, you go back to the space you were on before it, not the neighbor Herdr picks.

<img src="preview.png" alt="Last space picker" width="420"> <img src="preview-jump.png" alt="Jump dialog" width="420">

## Features

- **Toggle**: switch between a pair of spaces. If you're on neither, it goes to the one you last arrived on.
- **Picker**: a dialog to choose the pair. Fuzzy filter, arrow keys, Enter or click to add or remove. A full pair drops the space you left; Shift-Enter drops the other one.
- **Jump**: a dialog to go to any space, agent or pane. Spaces show their sidebar color; panes sit indented under their space with their program's icon and agent status. The fuzzy filter matches space and pane names, and a space stays listed when one of its panes matches. Enter or click goes there.
- **Back on close**: keeps a list of spaces you've shown and returns to the previous one when the shown space closes.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/last-space`.
2. Add a zero-size block to a personal layout (clone a shipped layout first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`), for example as a child of the root row:

   ```json
   { "id": "last-space", "type": "block", "content": { "mod": "last-space" }, "size": { "px": 0 } }
   ```

   The block draws nothing. It has to be there: the keys reach a shown copy, and going back on close runs in it.
3. Add to `global` in `~/.config/herdr-app/keys.json`:

   ```json
   "cmd-l": "last-space.toggle",
   "cmd-shift-l": "last-space.pick",
   "cmd-k": "last-space.jump"
   ```

4. Check it: `herdr-app check ~/.config/herdr-app/mods/last-space`.

## Keys and commands

| Key | Command | Action |
|---|---|---|
| `cmd-l` | `last-space.toggle` | Switch to the other space in the pair. Opens the picker if the pair isn't set or a space in it closed. |
| `cmd-shift-l` | `last-space.pick` | Open or close the picker. |
| `cmd-k` | `last-space.jump` | Open or close the jump list. Enter shows the selected space or focuses the selected pane. |

In the picker: type to filter, Backspace deletes (Cmd- or Alt-Backspace clears), ↑/↓ move, Enter toggles (Shift-Enter on a full pair replaces the other space), Esc closes.

The pair is stored in shared state under `last-space.pair`.

## What it runs and reaches

Nothing. No programs, no network, no files outside its folder.

## Development

`RECIPE.md` describes the views, behavior and gotchas. No tests.
