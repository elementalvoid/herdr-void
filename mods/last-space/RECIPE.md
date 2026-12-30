# Last space

One key flips between two spaces you chose. A second key opens a picker to choose them.
Separately, when the space you're looking at closes, you land back on the space you were on
before it instead of the neighbor Herdr picks.

![Last space](preview.png)
![Jump](preview-jump.png)

## What you see

- **Nothing, most of the time.** The mod lives in a 0px layout block and draws an empty `div()`.
- **The picker** (`cmd-shift-l`, or `cmd-l` with no usable pair): a centered dialog, 560×540,
  `frame: "none"`. The mod draws its own panel: `popover` background, 1px `border`, radius 16,
  padding 18, gap 10, text 13.
  - Header row: "Toggle between…" (15, semibold, `foreground`) on the left, "N/2 selected"
    (11, `dim`) on the right.
  - Filter field: 32px tall, radius 8, `background` fill, 1px `accent` border. Typed text in
    `foreground`, an `accent` "▏" caret, then a `dim` "Filter spaces…" placeholder while empty.
  - Space list (scrolls): rows 30px tall, radius 6, padding 10. An 18px column holds the space's
    8px color dot (as the sidebar colors it, see the jump list), then the name (truncated), a `dim`
    "current" on the shown space, the space's machine (`dim`, empty here), the hint (selected row
    only), and last a fixed 14px slot with an `accent` "✓" on spaces in the pair, so the check
    doesn't move as the hint comes and goes. The selected row has an `accent` + `40` alpha
    background. Hints: "↵ add", "↵ remove", or "↵ replace <pair[0]> · ⇧↵ replace <pair[1]>" when
    the pair is full; Shift-Enter replaces `pair[1]` instead of `pair[0]`. Hover is `input`.
    Empty states: "No matches." / "No spaces open." in `muted`.
  - A 1px `border` rule, then a footer of key hints (11px): key in `accent`, label in `dim`:
    `type filter`, `↑/↓ move`, `enter toggle`, `esc close`.
  - Order: the pair's spaces first, then alphabetical (case-insensitive, numeric). With a filter,
    fuzzy score first, ties alphabetical, pair still first.

## How it behaves

- **`cmd-l` → `last-space.toggle`.** With a pair of two open spaces stored under the shared key
  `"last-space.pair"` as `[left, arrived]`:
  - If you're on one of them, it shows the other one and stores `[current, other]`.
  - If you're on neither, it shows `pair[1]`, the one you last arrived on, and leaves the
    pair unchanged.
  - With no pair, a pair of fewer than two, or a pair with a closed space, it opens the picker.
  - If the picker is open, it closes it first. With a usable pair it then toggles; without one
    it just closes the picker and doesn't reopen it.
- **`cmd-shift-l` → `last-space.pick`.** Opens the picker, or closes it if it is open.
- **`cmd-k` → `last-space.jump`.** Opens the same dialog, 640×680, as a jump list (props `{pick: "jump"}`):
  title "Jump to…". Every space (the current one tagged "current"), each with an 8px dot in its
  sidebar color (shared `space.colors`, a theme color name or `#rrggbb`, default `ansi6`), followed by
  its terminal panes indented: the program icon (as the pane header draws it), the pane's name as
  the pane header names it, the program's title dim beside it, and a spinner (working) or dot
  (blocked, done). The filter matches space names and `label + title` of panes. A space whose name
  matches keeps all its panes; otherwise it shows only its matching panes, and it is dropped when
  neither matches. Groups sort by best score. The cursor starts on the first matching row.
  Enter or click closes it and runs `space.select` or `pane.focus {pane}` (which switches space).
  Shares `pickerId` with the picker, so either key closes whichever is open.
- **Picker keys.**
  - Typing goes to the filter. Backspace deletes a character; Cmd- or Alt-Backspace clears it.
    Any filter edit selects the top row.
  - ↑/↓ move the selection with wrap-around and scroll it into view.
  - Enter or click toggles the row in the pair.
  - Adding to a full pair drops `pair[0]`, the space you left, not the one you're on. The
    row hint names the space that will be dropped before you press Enter.
  - The selection stays on the toggled row when it moves into or out of the pair's group at
    the top. Esc closes.
- **Closed space → previous space.** The layout copy keeps a most-recent-first list of
  shown spaces. When `recent[0]` (the shown space) disappears and Herdr shows a different
  space than the next one on the list, it runs `space.select` back to that one. Herdr's
  pick is never recorded as visited.
- **Agent statuses:** not used.

### What needs the layout block

- **Only going back when a space closes needs it.** That logic runs in `render`, so it has to
  see every space change, which means a copy that is always loaded: a block in the layout.
- **The toggle doesn't need it.** The toggle only reads and writes the shared pair. It needs
  the block here only because the keys reach it as `<mod>.<command>`, which goes to a shown
  copy. In a layout without the block, `cmd-l` and `cmd-shift-l` do nothing. If you want the
  toggle without the block, bind `mod.open` to a separate one-shot mod instead.
  (An earlier version did that: a 1×1 popup that acted in `init` and closed itself.)

## Built from

- **Files:** `mods/last-space/`
  - `main.js` (exported `View`): layout copy and command loop.
  - `pick.js` (plain class `Pick`): the picker.
  - `fuzzy.js`: subsequence match, +2 for consecutive letters, +2 at a word start
    (after space, `-`, `_`, `/`, `.`).
  - `mod.json` `{ "place": "none", "title": "Last space" }`.
- **Layout block**, a child of the root row in the personal layout `void` (after `work`):
  `{ "id": "last-space", "type": "block", "content": { "mod": "last-space" }, "size": { "px": 0 } }`.
- **Keys** in `keys.json`, under `global`:
  `"cmd-l": "last-space.toggle"`, `"cmd-shift-l": "last-space.pick"`.
- **One mod, two roles, chosen in `init` by `props()?.pick`:**
  - Layout copy (no props): starts `cx.spawn` with a `nextCommand()` loop for `toggle` and
    `pick`, and runs the going-back logic in `render`. The open picker's overlay id is kept in
    module scope (`pickerId`) so both commands can close it; the picker copy clears it in
    `close()` when Esc or a click closes it.
  - Picker copy: `openOverlay({ mod: "last-space", props: { pick: true }, kind: "dialog",
    width: 560, height: 540, frame: "none" })`. `main.js` creates `new Pick(cx)` and passes
    `render` to it. Close with `closeOverlay(props().overlay)`.
- **`herdr` functions used:** `spaces`, `run("space.select")`, `shared` / `setShared`,
  `nextCommand`, `openOverlay`, `closeOverlay`, `props`, `theme`, `checking`.
- **Not used:** `exec`, network, or files outside the mod's own folder.

## Watch out

- **`props()` returns null for a layout block without props.** Use `props()?.pick`, or
  `herdr-app check` fails.
- **The filter is drawn by hand, not with a gpui-base `Input`.** `Input` takes ↑/↓ before
  `on_key_down` sees them.
- **`space.select` lands a render or two later.** The `going` guard ignores renders that still
  show Herdr's pick. Without it, the mod records Herdr's pick as visited and loops.
- **Going back: when Herdr already showed the right space, do nothing.** An earlier version
  skipped the space Herdr showed and went one further back.
- **Don't run commands inside `render`.** The going-back `space.select` is deferred with
  `cx.timer.after(0, ...)`.
- **`localeCompare` here ignores `sensitivity`**, so capitals sort first. Compare lowercased names.
- **`pickerId` resets on hot reload.** One press right after a reload may open a second picker.
- **`init` runs during `herdr-app check`.** Return before starting the command loop when
  `checking()` is true.
- **Some themes (nord-dark) make `hover`/`selected` the same as `popover`.** That's why the
  selected row uses `accent` with alpha.
- **Limits:** the pair holds exactly two spaces. The going-back history lasts only while the
  layout copy is alive; it starts empty after a layout switch or restart.

## Done when

- `herdr-app check mods/last-space` passes, and `herdr-app status` shows no errors.
- `herdr-app do last-space.pick` opens the 560×540 picker; Esc closes it.
- With two spaces in the pair, running `herdr-app do last-space.toggle` twice ends on the
  starting space (`herdr-app status` `space`).
- After a toggle, with a full pair, selecting a space outside the pair shows "↵ replace <the
  space you just left>" (`pair[0]`), and Enter swaps it in. Shift-Enter swaps out the other one.
- `cmd-shift-l` pressed twice opens then closes the picker.
- Visit A → C → B, close B: if Herdr shows C, you stay on C. Visit A → D → B, close B with
  Herdr showing C: you go back to D.
