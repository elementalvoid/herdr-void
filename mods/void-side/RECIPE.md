# Void side

The sidebar of the `void` layout: a clone of Herdr's shipped `sheet-side` (version 0.1.21) that
puts agents inside the spaces list. Each space folds to one line with its agents under it. The
space you're in opens to show its panes, one row per pane with its folder, git line, agent and
status. Helpers open in a peek dialog instead of switching tabs. Text is a little larger and rows
a little tighter than the shipped sidebar.

## What you see

One mod, four blocks in the sidebar column, chosen by `props.part`. Top to bottom:

- **`top`** (46px, `window_drag`). On macOS with window buttons: only the fold button on the
  right. Elsewhere: a "Search or run" field (28px, radius 7, `hover` fill, `dim` text 13, the
  Herdr icon, the `app.palette` key at 11.5 when the sidebar is at least 210px) and the fold button
  (26px, `sidebar` icon, 15px).
- **`spaces`** (weight 1, min 90). On macOS (not fullscreen) the search field sits here, under the
  window buttons. Then a 30px "Spaces" heading (11.5, medium, `dim`) with a `+` button. Then the
  scrolling list, text 13:
  - **Machine groups**, always, even with only this computer: a 28px header (13, semibold,
    `foreground`), a `monitor` or `server` icon, the name ("This computer" here), connection
    state, a `+` for a new space there, a 6px dot (`ansi2` connected, `dim` otherwise) and a
    fold chevron. Each group ends with a 1px `border` divider (margin 4 vertical, 8 horizontal).
    Login guidance and a rebuilt-machine Connect row are as shipped, at 11.5.
  - **Space rows**: radius 7, padding left 4 / right 8, gap 6. A mark (15px color dot or emoji;
    an 18px letter square with Space marks = Letter; worktrees indent 22 with a `branch` icon),
    then the name (`foreground` when active, `muted` otherwise). The active space has a
    `selected` background; others get `hover` on hover. Without a git line the row is 26px.
  - **Git line** (11.5, `dim`) on its own line under the name, indented to line up with it: repo ·
    branch, then `↑n` `↓n`. Repo goes when it matches the name or the space is a worktree;
    branch goes when it matches the name or is `main`/`master`. Nothing shows if all of that is
    empty. Shown only for spaces with at most one terminal pane.
  - **A folded space** with more than one pane shows "N panes" (11.5, `dim`) on the right of the
    name. Its agents follow as full agent rows, indented to line up with the name.
  - **An open space** with more than one pane shows one row per terminal pane, in tab order:
    left margin indent − 2, padding 6 × 3, radius 7. An icon slot (15px, the agent's program
    icon), the label (13; `foreground` for the focused pane of the active space, else `muted`),
    then for an agent its age, helper fold and status mark. Under it a git line that always
    shows repo · branch. The label is the pane's name, else its folder shortened to fit
    (`~` for home, leading segments cut to 3, 2, then 1 characters, last resort `…/<last>`),
    else the terminal id. The focused pane of the active space has a `hover` background.
    Agents whose pane isn't listed follow as full agent rows.
  - **Agent rows** (26px, padding 8, gap 7, radius 7): program icon (15px), title, machine name
    for a remote agent (11.5, `dim`), helper fold, age, status mark. Helper rows (26px, left
    padding 28) hang off it with `input`-colored tree lines.
  - **Age** (11.5): time since the agent's last status change (`45s`, `12m`, `3h`, `2d`). It's
    `ansi2` (green) under one hour, `dim` after.
  - **Narrow** (sidebar under 160px): the shipped compact rail, one 32px cell per space with a
    status glyph (10.5).
- **`agents`** (weight 1, min 90). Hidden in `void.json`. When shown: an "Agents N" heading with
  "N need you" in `blocked` when grouped by space, a sort button, and the shipped agent list
  (pinned, then by status or by space) with 26px rows.
- **`foot`** (32px). A 1px `border` line on top, then the machine button (28px, 13, `muted`,
  "This computer" or the active space's machine, chevron) and a settings button with an
  `accent` 5px dot when an update is ready.
- Popup menus (220×320 machines, 216×260 space) are copies of this mod with `props.menu`. Menu
  text is 13, hints 11.5.

## How it behaves

- **Agent status marks** (same in space rows, pane rows and the agents list):
  - **blocked**: an 18px pill, `blocked` + `26` alpha background, `blocked` text 10.5 semibold,
    "Needs you" ("!" when compact).
  - **working**: a 12px `spinner.svg` in `working`, turning every 900ms.
  - **done**: a 7px filled dot in `done`.
  - **idle**: a 7px ring, 1.5px `idle` border. An idle agent's title is `muted` unless focused.
  - Rail: `●` for blocked and done, `·` otherwise, colored by status.
- **Folding spaces.** Every space is folded unless you opened it. The space you're in opens
  while you're in it and folds again when you leave. Cmd-click a space to keep it open after
  you leave (saved in `spaces.open`). Cmd-click an open space to fold it; if you're in it, it
  stays folded until you leave and come back (`spaces.peekFold`).
- **Clicks.** Click a space: `space.select`. Drag a space onto another of the same machine:
  `space.move` (an `accent` 2px line marks the drop, the dragged row fades to 0.5). Right-click
  a space: the space menu. Click a pane row or agent row: `pane.focus`. Click an agent's icon or
  chevron: fold or show its helpers (the count shows while folded, colored by the most urgent
  helper; a blocked helper forces them open). Click a machine header: fold the group.
- **Helpers open in a peek.** Clicking a helper row opens a dialog at 80% × 80%: a 30px
  `void-peek` bar over the helper's terminal. It doesn't switch tabs or focus a pane.
- **`agent.next` / `agent.prev` / `agent.select`** follow the sidebar's order: agents in the
  order the spaces list draws them. Not set while the sidebar is narrow.
- **Age for pi agents.** For an idle or done agent whose terminal has a `pi.session` label, the
  age counts from the last entry in that session file when it's older than the core's time.
  This survives reboots, which the core's status time doesn't.
- **Hover** only highlights rows. There is no pin button on hover.
- **Fold button** (`top`): folds the sidebar to a 76px rail on macOS (44px elsewhere), or hides it
  when Sidebar button = Hide (shows `sheet-left-margin` instead). Clicking again restores the
  remembered width (default 268).

## Built from

- **Files**, `mods/void-side/`:
  - `main.js`: the `View`; picks `top`, `spaces`, `agents`, `foot` or a menu from `props()`.
    Unknown or missing `part` means `spaces`.
  - `spaces.js`: `SpaceList`, machine groups, space rows, pane rows, git lookups.
  - `agents.js`: `AgentList`. Exports `appIcon` and `mark` for `spaces.js`. `bySpace(t)` returns
    each space's agents as `{ agent, row, helpers, fold, age }`.
  - `menus.js`: machine and space popup menus.
  - `sidebar.js`: fold, hide and width memory for the `sidebar` node.
  - `cwd.js`: `shortenCwd(cwd, home, max)`.
  - `mod.json`: `{ "place": "none", "cloned_from": { "name": "sheet-side", "version": "0.1.21" } }`.
- **Layout** `layouts/void.json`, the `sidebar` column (268px, min 44, max 480):
  `sidebar-top` (`part: "top"`, 46px, `window_drag`), `sidebar-lists` column with `spaces`
  (`part: "spaces"`, weight 1, min 90) and `agents` (`part: "agents"`, weight 1, min 90,
  hidden), `spotify-player-side` (another mod), `sidebar-footer` (`part: "foot"`, 32px). A
  hidden `sheet-left-margin` node elsewhere in the layout. Layout options read:
  `sidebar_button`, `space_marks`, `helpers`.
- **Shipped mods used**: `workspace-chrome` (its `*.svg` icons and `spinner.svg`), `agents` (the
  sort popup), `machine-add`. Personal mod: `void-peek` (the helper peek bar). Art:
  `frame/welcome/herdr.png`.
- **`herdr` functions**: `spaces`, `panes`, `agents`, `terminals`, `machines`, `focused`,
  `layout`, `layoutOptions`, `keys`, `updates`, `window`, `theme`, `home`, `props`, `shared` /
  `setShared` (`agents.sort`, `space.colors`, `sidebar.width`, per-layout widths), `setAgentOrder`,
  `openOverlay`, `closeOverlay`, `exec`, `hc`, `watchFolder`, `checking`.
- **Commands**: `space.select`, `space.move`, `space.new`, `pane.focus`, `app.palette`,
  `app.settings`, `mod.open`, `layout.resize`, `layout.show`, `layout.hide`, and the space menu's
  commands.
- **Programs**: `git` (`rev-parse`, `symbolic-ref`, `rev-list`) per space and pane folder, on the
  space's machine; `hc machine ls --json` and machine repair commands; `tail -n 1 <session file>`
  for pi sessions.
- **`localStorage`** (per `part`): `spaces.open`, `spaces.peekFold`, `machines.folded`,
  `machines.reconnecting`, `helpers.folded`, `agents.changed`, `idle.open`. `spaces.folded` from
  an older version is removed on start.

## Watch out

- **Menus open `void-side`, not `sheet-side`.** `openOverlay` calls in `main.js` and `spaces.js`
  name the mod; a fresh clone that keeps `sheet-side` opens the shipped menus.
- **The `spaces` copy builds its own `AgentList`.** `localStorage` is keyed by props, so its
  helper folds are separate from the `agents` block's.
- **Both lists call `setAgentOrder`.** With the `agents` block shown too, whichever renders last
  wins. `void.json` keeps `agents` hidden.
- **Pane label width is estimated**, not measured: about 7.5px per character at 13pt, from the
  sidebar width minus padding, icon, mark and (for an agent) 30px of age. Minimum 8 characters.
- **Program titles go stale**, so pane rows use the folder, not the terminal title.
- **A folded multi-pane space shows no git line.** One pane's repo would misdescribe the rest.
- **Remote panes** get no `~` shortening; their home isn't known here.
- **`pi.session`** is a terminal label set by a pi extension outside this repo. Without it, ages
  use the core's `since`, else the time this copy first saw the status.
- **`spaces.open` never prunes** ids of closed spaces.
- **Removed from the shipped mod**: the hover pin button (pinned agents still show pinned), the herd
  setup card and its `hc network status` poll, the herd menu entries ("Add a machine…", "Your
  herd settings"), the "SSH" badge on machine headers. The machine-logout warning opens
  `machine-add` at 560px without the `ssh` tab prop.
- **`init` runs during `herdr-app check`**: `persist` is false then, so nothing is written.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/void-side` passes; `herdr-app status` shows no errors.
- The `void` layout shows the top bar, the spaces list and the footer; the agents block stays hidden.
- A "This computer" header with a divider under it shows even with no other machines.
- Switching spaces opens the new one and folds the old one, unless the old one was Cmd-clicked open.
- In a space with two terminal panes, each pane shows its own row with folder and git line;
  clicking one focuses that pane.
- A working agent shows a spinner, a blocked one "Needs you", an idle one a ring; its age is
  green for the first hour.
- Clicking a helper row opens an 80% dialog with the `void-peek` bar; the tab doesn't change.
- `agent.next` steps through agents in the order the spaces list shows them.
- Right-clicking a space opens the `void-side` space menu (216×260).
