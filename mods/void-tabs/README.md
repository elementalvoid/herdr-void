# Void tabs

The tab row for the `void` layout. A clone of Herdr's shipped `sheet-tabs` (0.1.21) with one addition: a **Calendar** button, left of Files, that shows how many meetings are left today. The calendar data comes from a separate local `gcal` mod; without it the button shows `0` and does nothing useful.

## Features

- Shipped `sheet-tabs` behavior, unchanged: the active tab joins the terminal sheet below it, program icons, agent status (spinner, dots), close button, drag to reorder, double-click to rename, right-click menu, wheel or swipe to switch tabs, "‹ N" / "N ›" pills for tabs scrolled out of view.
- **+** opens the shipped new-tab menu.
- **Files** and **Changes** buttons open the side panel; the choice is remembered per space.
- Sidebar restore button when the sidebar is hidden; window buttons where the OS draws none.
- **Calendar** button: a badge with meetings not yet over today. It turns yellow (`ansi3`) 10 minutes before a meeting and red (`ansi1`), pulsing, 1 minute before. Tooltip: "N of M meetings left today. Next: <title> at <time>". Click opens the `gcal` mod.

## Install

1. Copy this folder to `~/.config/herdr-app/mods/void-tabs`.
2. In a personal layout, use it as the tab row block (in `void` it is the first child of the `work` column):

   ```json
   { "id": "tabs", "type": "block", "content": { "mod": "void-tabs" },
     "window_drag": true, "size": { "px": 46 } }
   ```

   The layout also needs the node ids the shipped `sheet-tabs` expects: `sidebar`, `sheet-left-margin`, `panel` and the stack `panel-body` with children `files` and `changes`. Clone the shipped `main` layout to get them.
3. For the Calendar badge, add the `gcal` mod and keep a 0px block for it so it keeps polling:

   ```json
   { "id": "gcal", "type": "block", "content": { "mod": "gcal" }, "size": { "px": 0 } }
   ```

4. `herdr-app check ~/.config/herdr-app/mods/void-tabs`

## Keys and commands

No keys of its own. The tab keys in `keys.json` (`tab.new`, `tab.next`, `tab.select:N`, ...) are app commands and work without this mod.

## What it runs and reaches

- Programs, network: nothing.
- Files: icons from other mods' folders (`workspace-chrome`, `pane`, `files`, `changes`, `tabs`, `gcal`). Its own per-space panel choice in `localStorage` key `panels`.
- Shared state: reads `gcal.data`, `gcal.settings`, `workspace.panels`; reads and writes the sidebar width key `["sidebar.width", <layout>]`.

## Differences from sheet-tabs

| | sheet-tabs 0.1.21 | void-tabs |
|---|---|---|
| `calendar.js` | none | Calendar button before Files |
| Tab feet SVGs | `mods/sheet-tabs/foot-*.svg` | `mods/void-tabs/foot-*.svg` |
| Hidden-tabs popup | opens `sheet-tabs` | opens `void-tabs` |
| `mod.json` | | adds `cloned_from` |

`calendar.js` copies the `gcal` mod's badge rules (`SOON_MS`, `URGENT_MS`, primary-calendar filter). Mods can't import each other, so when `gcal`'s badge changes, change `calendar.js` too.

## Development

See `RECIPE.md`. No tests; run `herdr-app check` after every change.
