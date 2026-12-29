# Void toast

The notification card Herdr shows in-app: a colored dot or icon, a bold title and one line of body. Clicking it does what the notification is for (e.g. goes to the agent) and closes it. A × in the top-right corner closes it without doing that. A clone of Herdr's shipped `toast` (0.1.21).

## What you see

One row filling the toast overlay (or, when Herdr passes `fitHeight`, full width, at least 70px tall, 12px vertical padding). `popover` background; `hover` under the pointer. Padding 18px left, 40px right, gap 12, items centered. Left to right:

- **Mark:** the notification's `icon` as an 18×18 image, else an 8px round dot colored by level: `error` → `blocked`, `warning` → `working`, `success` → `done`, `info` or none → `accent`.
- **Text column**, fills the rest:
  - Title, 13px semibold, `foreground`.
  - Body, 12px, `muted`, with a tooltip showing the full body.
  - Without `fitHeight`, both truncate to their first line. With it, they wrap.
- **Machine login case:** a body exactly `<name> needs login; run hc machine login <name>` becomes the title "<name> needs a login: run", then a row with `hc machine login <name>` (12px, `muted`, truncated, tooltip) and a "Copy" button (padding 6×3, radius 4, `raised`, 12px `foreground`, hover `hover`). After clicking it reads "Copied".
- **× button:** absolute, top 6, right 6, 26×26, radius 6, centered `mods/workspace-chrome/x.svg` at 14px. `muted`; on hover `input` background and `foreground` icon. Tooltip "Dismiss".

## How it behaves

- **Click the toast:** runs `action.name` with `action.args` (if any), then closes.
- **Click ×:** closes without running the action.
- **Click Copy:** copies the login command to the clipboard; the toast stays.
- **Agent statuses:** not read. Status colors are only used for the level dot.
- Nothing moves.

## Built from

- **Files:** `mods/void-toast/main.js` (exported `View`), `mod.json` `{ "place": "none", "cloned_from": { "name": "toast", "version": "0.1.21" } }`.
- **Layout:** root field `"toast": "void-toast"` in `layouts/void.json`.
- **Props** (from Herdr): `title`, `body`, `level`, `icon`, `action {name, args}`, `overlay`, `fitHeight`.
- **`herdr` functions:** `props`, `closeOverlay`, `run`, `theme`.
- **Art:** `mods/workspace-chrome/x.svg` (shipped).
- No programs, network or files.

### Differences from the shipped `toast`

- The × button (`toast-close`) and `.relative()` on the root.
- `.pl(18).pr(40)` instead of `.px(18)`.
- `.id("toast-body").tooltip(p.body)` on the body.

## Watch out

- **The × must stop the mouse-down and the click** (`cx.stop_propagation()` in both). Otherwise the toast's own click runs the action.
- **× hover uses `input`, not `raised`.** The toast turns `hover` under the pointer, and in some themes `hover` equals `raised`, so the button would vanish.
- **A tooltip needs an `.id`** on the element.
- **`props()` can be null** during `herdr-app check`; use `props() ?? {}`.
- Only used when Settings > Alerts is In-app. System notifications don't use it.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/void-toast` passes.
- With the `void` layout shown, a toast has a × in its top-right corner.
- Clicking × closes it and does not focus the agent; clicking elsewhere on it focuses the agent and closes it.
- A toast with a long body shows the full text in a tooltip on hover.
- `error`, `warning`, `success` and plain toasts show dots in `blocked`, `working`, `done` and `accent`.
