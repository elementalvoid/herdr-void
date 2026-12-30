// Toggle between two chosen spaces, and go back to the previous space when the shown one closes.
// The copy in a zero-size layout block watches space changes and takes the key commands:
//   last-space.toggle: switch between the two spaces in shared "last-space.pair" ([left, arrived]);
//                      no pair yet, or one of its spaces closed: opens the picker instead.
//                      closes the picker if it is open.
//   last-space.pick:   open the picker (this mod again, as a dialog with props {pick: true}), or close it if open.
//   last-space.jump:   open the jump list (props {pick: "jump"}): fuzzy-find a space, Enter shows it. Or close it if open.
import { View, div } from "gpui-kit";
import { spaces, run, props, shared, setShared, checking, nextCommand, openOverlay, closeOverlay } from "herdr";
import { Pick } from "./pick.js";

// The open picker's overlay id. Module scope so the picker copy can clear it when it closes (Esc, click).
// shortcut: resets on hot reload, so one press right after a reload may open a second picker.
/** @type {string | undefined} */
let pickerId;

export default class LastSpace extends View {
  /** @param {any} _props @param {import("gpui-kit").Context} cx */
  init(_props, cx) {
    if (props()?.pick) {
      this.pick = new Pick(cx);
      return;
    }
    /** @type {string[]} Spaces shown, most recent (the current one) first. */
    this.recent = [];
    /** @type {string | undefined} */
    this.going = undefined;
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") this.toggle();
        else if (c === "pick" || c === "jump") {
          if (pickerId) closeOverlay(pickerId);
          else this.openPick(c === "jump" ? "jump" : true);
        }
      }
    });
  }

  /** @param {true | "jump"} [pick] */
  openPick(pick = true) {
    pickerId = openOverlay({ mod: "last-space", props: { pick }, kind: "dialog", width: pick === "jump" ? 640 : 560, height: pick === "jump" ? 680 : 540, frame: "none" });
  }

  async close() {
    if (this.pick && pickerId === props()?.overlay) pickerId = undefined;
  }

  toggle() {
    const ids = spaces().map((s) => s.id);
    const cur = spaces().find((s) => s.active)?.id;
    const pair = shared("last-space.pair");
    const wasOpen = pickerId;
    if (pickerId) closeOverlay(pickerId);
    if (!cur || !Array.isArray(pair) || pair.length !== 2 || !pair.every((id) => ids.includes(id))) {
      // Picker was open but the pair is incomplete: just close it, don't reopen.
      if (!wasOpen) this.openPick();
      return;
    }
    // Off the pair (moved by other means): go back to the one you last arrived on.
    const to = cur === pair[1] ? pair[0] : pair[1];
    if (cur === pair[0] || cur === pair[1]) setShared("last-space.pair", [cur, to]);
    run("space.select", { id: to });
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    if (this.pick) return this.pick.render();
    if (checking()) return div();
    const ids = spaces().map((s) => s.id);
    const now = spaces().find((s) => s.active)?.id;
    // Until our space.select lands, renders still show Herdr's pick: ignore them.
    if (this.going && ids.includes(this.going) && now !== this.going) return div();
    this.going = undefined;
    const closed = this.recent[0] && !ids.includes(this.recent[0]);
    this.recent = this.recent.filter((id) => ids.includes(id));
    const back = this.recent[0];
    // Herdr's pick never counts as visited.
    if (closed && back && back !== now) {
      this.going = back;
      cx.timer.after(0, () => run("space.select", { id: back }));
      return div();
    }
    if (now) this.recent = [now, ...this.recent.filter((id) => id !== now)];
    return div();
  }
}
