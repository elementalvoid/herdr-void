# Void peek

A thin bar across the top of a dialog that shows a sub-agent (a helper an agent started with `hc run`). It says which helper it is, how it's doing and who started it, and gives three buttons: jump to the parent agent's pane, send the helper Esc, or close the dialog. The helper keeps running after the dialog closes. A clone of Herdr's shipped `peek` (0.1.21).

## What you see

One row, full width, 30px tall (the block height the opener gives it). `surface` background, 1px `border` line at the bottom, padding 12px left and right, gap 8, text 12px. Left to right:

- **Status glyph**, 12px wide, in the status color (`t[status]`, else `dim`): a braille spinner for `working`, "○" for `idle`, "●" for `blocked` or `done`, "·" with no status.
- **Program icon**, 14px, from the terminal's `program` (tinted `foreground` when `tint`, else the image). Omitted without an icon.
- **Name**, semibold, `foreground`, truncated: the terminal's `name`, else `template`, else `program.name`, else its address.
- **Status word** in the status color: "working", "needs you" (blocked), "finished" (done), "idle".
- **"from <parent>"** in `dim`, truncated: the parent terminal's name or address. Omitted without a parent.
- A spacer.
- **Buttons**, each padding 8×2, radius 5, `muted` text; on hover `hover` background and `foreground` text:
  - "↗ parent", only when some ancestor has a pane.
  - "⎋ esc".
  - "✕".

## How it behaves

- **Statuses:** read from `agents()` for this address, else the terminal's own `status`. `working` spins (10 braille frames, 90 ms each, native `.frames`); `blocked` reads "needs you"; `done` "finished"; `idle` shows "○".
- **↗ parent:** walks `parent` links from the helper's parent until it finds a terminal shown in some pane (`panes()`). Runs `pane.focus {terminal}` on it and closes the dialog. Hidden if no ancestor has a pane.
- **⎋ esc:** runs `terminal.send_key {keys: "escape", terminal}`. The dialog stays open.
- **✕:** closes the dialog.
- **Esc key:** the bar takes the keyboard on open, so Esc closes the dialog. It focuses again 600 ms later, because the click that opened the dialog takes focus back. Clicking the terminal moves the keyboard there; Esc then goes to the helper, not the bar.
- Nothing moves except the spinner.

## Built from

- **Files:** `mods/void-peek/main.js` (exported `View`), `mod.json` `{ "place": "none", "title": "Peek", "cloned_from": { "name": "peek", "version": "0.1.21" } }`.
- **Opened by** `mods/void-side/agents.js` (`subRow`, clicking a helper row): `openOverlay({ kind: "dialog", width: 0.8, height: 0.8, layout: { type: "column", children: [ { type: "block", size: { px: 30 }, content: { mod: "void-peek", props: { terminal: k.address } } }, { type: "block", content: { terminal: k.address } } ] } })`. A dialog, not `terminal.peek`, so the tab doesn't switch.
- **Props:** `terminal` (the helper's address, from the opener) and `overlay` (added by Herdr to mods in an overlay layout).
- **`herdr` functions:** `agents`, `terminals`, `panes`, `run`, `theme`, `props`, `closeOverlay`.
- **Commands:** `pane.focus`, `terminal.send_key`.
- **Focus:** `cx.focus_handle()` in `init`, `.focus()` at once and in `cx.timer.after(600, …)`; the row has `.id("peek-bar").track_focus(handle).on_key_down(…)` and stops propagation on `escape`.
- No programs, network, files or art.

### Differences from the shipped `peek`

- `peek` offers "↗ go to" (its own pane) or "↗ keep" (`terminal.keep` into a space on the terminal's machine, via a `keepSpace` helper and `spaces()`). `void-peek` drops both and `keepSpace`, and offers "↗ parent" instead.
- Adds "⎋ esc".
- Adds the focus handle and Esc-to-close.

## Watch out

- **Esc in an overlay layout goes to its terminals.** Without the bar holding focus, Esc reaches the helper and the dialog never closes from the keyboard. Keep the 600 ms re-focus; the opening click steals focus otherwise.
- **The ancestor walk needs a `seen` set.** `parent` links can loop or dangle.
- **The parent may itself be a helper with no pane.** Go to the nearest ancestor with a pane, not just `parent`.
- **`props()` can be null** during `herdr-app check`; use `props() ?? {}`.
- The opener must stop propagation on the helper-row click: the row sits inside an agent row whose own click runs `pane.focus`, which would close the dialog.
- Herdr's shipped `peek` still serves `terminal.peek` and address links; this clone only appears where `void-side` opens it.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/void-peek` passes.
- Clicking a helper row in the `void` sidebar opens an 80% dialog with this bar on top and the helper's terminal below.
- A working helper shows a spinning glyph and "working"; a finished one "finished".
- Esc right after opening closes the dialog; the helper still shows in `hc ls`.
- "⎋ esc" interrupts the helper (it receives Esc) and the dialog stays open.
- "↗ parent" focuses the parent agent's pane and closes the dialog.
