# Void side

The sidebar for the `void` Herdr layout. A clone of Herdr's shipped `sheet-side` (0.1.21) that shows
agents inside the spaces list instead of a separate agents list.

## Features

- Spaces fold to one line, with their agents under them. The space you're in opens while you're in it.
- Cmd-click a space to keep it open, or to fold the one you're in.
- An open space with several panes lists each pane: folder, git repo and branch, agent, age, status.
- Git line (repo, branch, ahead/behind) on its own line under the space name.
- Agent age turns green while under an hour old. For pi agents it counts from the session's last entry.
- Clicking a helper agent opens it in a peek dialog (`void-peek`) without switching tabs.
- `agent.next` / `agent.prev` follow the order the sidebar shows.
- Machine groups always show, even with only this computer.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/void-side`. It also needs the shipped
   `workspace-chrome` mod (icons) and the personal `void-peek` mod.
2. In a personal layout, give the column with `"id": "sidebar"` these blocks:

   ```json
   { "id": "sidebar-top", "type": "block", "content": { "mod": "void-side", "props": { "part": "top" } },
     "size": { "px": 46 }, "window_drag": true },
   { "id": "spaces", "type": "block", "content": { "mod": "void-side", "props": { "part": "spaces" } },
     "size": { "weight": 1 }, "min": 90 },
   { "id": "agents", "type": "block", "content": { "mod": "void-side", "props": { "part": "agents" } },
     "size": { "weight": 1 }, "min": 90, "hidden": true },
   { "id": "sidebar-footer", "type": "block", "content": { "mod": "void-side", "props": { "part": "foot" } },
     "size": { "px": 32 } }
   ```

   Keep `agents` hidden: both lists set the agent order. Hiding the sidebar shows a node with id
   `sheet-left-margin`, as in the shipped layout.
3. `herdr-app check ~/.config/herdr-app/mods/void-side`

## What it runs and reaches

- **Programs**: `git` in each space's and pane's folder (on that space's machine), `hc machine ls`
  and machine repair commands, `tail -n 1` on pi session files.
- **Files outside its folder**: pi session files named by a terminal's `pi.session` label.
- **Network**: nothing.

## Differences from sheet-side

- Agents show under their space and pane; the separate agents block is hidden.
- Spaces folded by default; Cmd-click to keep one open.
- Pane rows for open multi-pane spaces; git line moved under the name.
- Agent rows 26px (was 30); text sizes up (12.5 → 13, 11 → 11.5); machine headers bold and larger.
- Age uses the core's status time, is green under an hour, and reads pi session times.
- Helper click opens a `void-peek` dialog instead of `terminal.peek` / `pane.focus`.
- Removed: hover pin button, herd setup card and menu entries, the "SSH" badge on machine headers.
- Menus open `void-side` copies.

## Development

`RECIPE.md` describes the views, behavior and calls in detail. No tests.
