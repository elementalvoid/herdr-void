# Void tabs

A tab strip across the top of the work area. The active tab is a raised card the color of the terminal sheet, with curved feet joining it to the sheet below; other tabs are flat, muted text. A **+** button follows the tabs. On the right sit a **Calendar** button with a meeting-count badge, then **Files** and **Changes** panel buttons. It is Herdr's shipped `sheet-tabs` 0.1.21 plus the Calendar button.

## What you see

Left to right, in a 46px layout block on the layout's `chrome` background. Everything sits in a 35px band at the bottom of the block. Row padding: left 11 (4 when compact, more on macOS to clear the traffic lights when the sidebar is narrow or hidden), right 12 (4 when compact).

- **Show-sidebar button** (only when the `sidebar` node is hidden): 28px, radius 6, `mods/workspace-chrome/sidebar.svg` 15px, `muted`, `hover` background.
- **"‹ N" pill** (only when tabs are scrolled off the left): 22px tall, radius 11, text 11.5 medium, `raised` background, `muted` text.
- **Tabs**, horizontally scrolling. Each tab: 35px tall, padding 13, gap 7, top corners radius 9, text 12.5.
  - Program icon 14px (tinted icons take the text color); 0.6 opacity on inactive tabs.
  - Name, truncated at 170px. A tab Herdr named follows its agent's live title; a name the person gave stays.
  - Zoomed tab: `mods/pane/unzoom.svg` 12px in `accent`.
  - Status: see How it behaves.
  - Inactive: `muted` text, `hover` background on hover.
  - Active: `background` fill, `foreground` text, medium weight, 9px slot padding each side holding 9px quarter-circle "feet" (`foot-left.svg`, `foot-right.svg`) in the same color, and a 12px close icon (`mods/pane/close.svg`) in `dim`. If the sheet shows one full-screen program (one pane, or the zoomed pane) with its own background, the tab takes that color and black or white text, whichever contrasts more.
  - When tabs overflow: a 36px gradient from transparent to `chrome` covers the clipped edge.
- **"N ›" pill**: as "‹ N", for tabs off the right.
- **+**: 28px, radius 6, `mods/workspace-chrome/plus.svg` 15px, `muted`.
- Flexible gap.
- **Calendar button**: 28px tall, padding 9, gap 6, radius 7, right margin 4, text 12.5 in `muted`; `hover` background with `foreground` text on hover. `mods/gcal/calendar.svg` 14px, "Calendar", then a badge: 16px tall, padding 6, radius 8, text 11, showing the count of today's meetings not yet over.

  | State | Badge background | Badge text | Label/icon |
  |---|---|---|---|
  | No meetings left | `raised` | `muted` | `muted` |
  | Meetings left | `accent` | `accent_foreground` | `muted` |
  | Next starts within 10 min | `ansi3` | `background` | `ansi3` |
  | Next starts within 1 min | `ansi1`, opacity loop 0.25 to 1 every 800ms | `background` | `ansi1` |

  An error from the calendar source adds a 6px `ansi1` dot at top 3, right 3.
- **Files** / **Changes**: 28px tall, padding 9, gap 6, radius 7, text 12.5, icons `mods/files/file.svg` / `mods/changes/changes.svg` 14px. Open panel: `selected` background, `foreground` text; else `muted`. Shown only for panels listed in shared `workspace.panels` (default `["files","changes"]`).
- **Window buttons** (only where `window().buttons` is set, not macOS): minimize, maximize/restore, close from `mods/tabs/win-*.svg`, 16px left margin.

## How it behaves

- **Agent status** on tabs (and in the hidden-tabs popup):
  - working: `mods/workspace-chrome/spinner.svg` 12px in `working`, spinning every 900ms.
  - blocked / done: 6px dot in `blocked` / `done`.
  - idle: nothing.
- **Tabs:** click selects (`tab.select`, on mouse up). Press on one tab and release on another: `tab.move` to the release tab's place. Double-click: `tab.rename`. Right-click: shipped `menu` popup, 200 wide, props `{ tab: "tab", target: { id, space } }`. Close icon: `tab.close`.
- **Wheel:** one notch = `tab.prev` (up) / `tab.next` (down). Touchpad: first step after 20px, then one per 60px, at most one per 100ms; a 250ms pause or a direction change starts over.
- **Selected tab** always scrolls into view, also after renames or status changes widen earlier tabs.
- **Overflow pills:** click opens a popup (another copy of this mod, props `{ hidden: [tab ids] }`), 220 wide, height `min(310, n*31+10)`. Rows 31px, `popover` background, text 12.8. ↑/↓ move with wrap, Enter selects, Esc closes, click selects. More than 9 rows: 300px tall, scrolls.
- **+** opens the shipped `new-menu` popup, 250×512.
- **Panels:** clicking Files/Changes runs `layout.select { stack: "panel-body", child }` and `layout.show { id: "panel" }`; clicking the open one runs `layout.hide { id: "panel" }`. The choice is saved per space in `localStorage` `panels` and restored on space switch.
- **Calendar:** tooltip "N of M meetings left today. Next: <title> at h:mm AM/PM", or the source's error text. Click: `mod.open { name: "gcal" }`.
- **Narrow row:** compact mode (under 90px left for tabs) drops padding and feet; under 145px for the active tab it hides its status and close icon. Panel buttons lose labels, then disappear, before the active tab is squeezed. The Calendar button always shows.
- **Sidebar:** the show-sidebar button and layout option `sidebar_button` (`rail` folds to 76px on macOS / 44px elsewhere, `hide` hides it). Width is remembered under shared key `["sidebar.width", <layout name>]`, default 268. `sheet-left-margin` is shown while the sidebar is hidden.

## Built from

- **Files:** `main.js` (shipped `sheet-tabs` code with three edits), `sidebar.js` (shipped, unchanged), `calendar.js` (new), `foot-left.svg`, `foot-right.svg`, `mod.json` `{ "place": "none", "title": "Sheet tabs", "cloned_from": { "name": "sheet-tabs", "version": "0.1.21" } }`.
- **Edits to the shipped `main.js`:** import `calendarButton` from `./calendar.js` and add it as the first child of the right-hand group; foot SVG paths `mods/void-tabs/...`; hidden-tabs popup `openOverlay({ mod: "void-tabs", ... })`.
- **Layout (`void`):** `work` column, first child `{ "id": "tabs", "type": "block", "content": { "mod": "void-tabs" }, "window_drag": true, "size": { "px": 46 } }`. Node ids it reads or drives: `sidebar`, `sheet-left-margin`, `panel`, `panel-body` (stack of `files`, `changes`). Root-level `{ "id": "gcal", "content": { "mod": "gcal" }, "size": { "px": 0 } }` keeps the calendar data fresh.
- **One mod, two roles** chosen in `init` by `props()?.hidden`: the tab row, or the hidden-tabs popup.
- **`herdr` functions:** `spaces`, `panes`, `layout`, `layoutOptions`, `window`, `settings`, `theme`, `props`, `shared` / `setShared`, `openOverlay` / `closeOverlay`, `checking`, `run`.
- **Commands:** `tab.select`, `tab.move`, `tab.rename`, `tab.close`, `tab.prev`, `tab.next`, `layout.select`, `layout.show`, `layout.hide`, `layout.resize`, `mod.open`, `window.minimize`, `window.maximize`, `window.close`.
- **Shipped mods used:** `menu`, `new-menu`; icons from `workspace-chrome`, `pane`, `files`, `changes`, `tabs`.
- **Calendar contract** (`calendar.js`): reads shared `gcal.data` = `{ events: [{ calendar, title, start, end, allDay, declined }], error? }` (times in ms) and `gcal.settings.primary`. Counts events where `calendar === primary`, not declined, not all-day. "Left" = `end > now`; "soon" = next start within `SOON_MS` (10 min); "urgent" = within `URGENT_MS` (1 min). These mirror the `gcal` mod's own badge.
- **Programs, network:** none.

## Watch out

- **Mods can't import each other.** `calendar.js` duplicates `gcal`'s badge rules. Change both together.
- **Without `gcal`:** the Calendar button still draws, with badge `0` on `raised`, tooltip "0 of 0 meetings left today", and no icon (`mods/gcal/calendar.svg` is missing). Clicking runs `mod.open { name: "gcal" }`, which fails. With `gcal` installed but no layout block for it, data never loads and the badge stays `0`.
- **Foot and popup paths are hard-coded** to the mod's folder name. A rename must update `foot-*.svg` paths and the popup's `mod`.
- **Panel buttons need the node ids** `panel` and `panel-body`; without them they do nothing.
- **`props()` is null** for the layout block; use `props()?.hidden`.
- **The Calendar button is not in the width budget** for compact mode and panel buttons, so on very narrow rows it can crowd the tabs.
- `mod.json` still says `"title": "Sheet tabs"`.

## Done when

- `herdr-app check mods/void-tabs` passes and `herdr-app status` shows no errors.
- The active tab matches the sheet's color with curved feet; switching tabs moves the card.
- A working agent's tab shows the spinner; a blocked one a `blocked` dot.
- With more tabs than fit, a "N ›" pill appears; clicking it lists those tabs and Enter selects one.
- Files opens the Files panel; switching spaces and back restores each space's panel choice.
- With `gcal` loaded, the Calendar badge counts today's remaining primary-calendar meetings and turns `ansi3` within 10 minutes of the next one.
