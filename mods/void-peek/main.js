// The bar on top of a peeked agent (an overlay the agents list opens for a
// sub-agent): who it is and how it's doing, ↗ to go to its nearest ancestor
// with a pane (its parent agent), ⎋ to send Esc to the agent, ✕ or Esc (while the bar
// has the keyboard, as on open) to close the overlay (the terminal keeps running).
// Props: { terminal, overlay }.

import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, terminals, panes, run, theme, props, closeOverlay } from "herdr";

const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// The icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}
const WORDS = { working: "working", blocked: "needs you", done: "finished", idle: "idle" };

export default class Peek extends View {
  init(_props, cx) {
    // The bar holds the keyboard on open so Esc closes the dialog; click the terminal to type to the agent.
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(600, () => this.handle.focus()); // the opening click takes focus back (as in help/jump)
  }

  term() {
    return terminals().find((t) => t.address === props()?.terminal);
  }

  status() {
    const addr = props()?.terminal;
    return agents().find((a) => a.address === addr)?.status ?? this.term()?.status ?? null;
  }

  button(t, id, label, onClick) {
    return div()
      .id(id)
      .px(8)
      .py(2)
      .rounded(5)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(onClick)
      .child(label);
  }

  render() {
    const t = theme();
    const { terminal, overlay } = props() ?? {};
    const k = this.term();
    const st = this.status();
    const pic = icon(k?.program, 14, t.foreground);
    const parent = k?.parent ? terminals().find((p) => p.address === k.parent) : null;
    // ↗ goes to the nearest ancestor that has a pane (the parent, unless it's a helper too).
    const all = terminals();
    const withPane = new Set(panes().map((p) => p.terminal));
    let goal = k?.parent;
    for (const seen = new Set(); goal && !withPane.has(goal) && !seen.has(goal); seen.add(goal)) goal = all.find((p) => p.address === goal)?.parent;
    if (!withPane.has(goal)) goal = null;
    const glyph = st === "working" ? SPIN[0] : st === "idle" ? "○" : st ? "●" : "·";
    return h_flex()
      .id("peek-bar")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        closeOverlay(overlay);
        cx.stop_propagation();
      })
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
      .child(div().w(12).flex_none().text_color(t[st] ?? t.dim).when(st === "working", (el) => el.frames(SPIN, 90)).child(glyph))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().truncate().font_semibold().text_color(t.foreground).child(k?.name || k?.template || k?.program?.name || terminal || ""))
      .when(Boolean(st), (el) => el.child(div().flex_none().text_color(t[st] ?? t.dim).child(WORDS[st] ?? st)))
      .when(Boolean(parent), (el) => el.child(div().truncate().text_color(t.dim).child(`from ${parent.name || parent.address}`)))
      .child(div().flex_1())
      .when(Boolean(goal), (el) =>
        el.child(
          this.button(t, "keep", "↗ parent", () => {
            run("pane.focus", { terminal: goal });
            closeOverlay(overlay);
          }),
        ),
      )
      .child(this.button(t, "esc", "⎋ esc", () => run("terminal.send_key", { keys: "escape", terminal })))
      .child(this.button(t, "close", "✕", () => closeOverlay(overlay)));
  }
}
