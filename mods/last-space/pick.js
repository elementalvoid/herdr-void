// Choose the two spaces last-space toggles between (shared "last-space.pair").
// Type to fuzzy-filter. ↑/↓ moves the selection; typing always goes to the filter.
// Enter or click toggles a space in the pair. When full, a new pick replaces pair[0]
// (Shift-Enter: pair[1] instead)
// (the one you left, per main.js's [left, arrived] order). Esc closes.
// A plain class main.js drives when opened as a dialog with props {pick: true}.
// With props {pick: "jump"} it is a jump list instead: each space with its panes indented under it.
// The filter matches space names and pane labels; a space stays when one of its panes matches.
// Enter or click shows the space (space.select) or pane (pane.focus) and closes.
// The filter is drawn here, not a gpui-base Input: Input eats ↑/↓ before on_key_down sees them.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, props, closeOverlay, shared, setShared, theme, run } from "herdr";
import { fuzzy } from "./fuzzy.js";

/** @typedef {{ s: import("herdr").SpaceInfo, p?: import("herdr").PaneInfo, label?: string, detail?: string | null, hit?: boolean }} Row */

/** @param {import("herdr").SpaceInfo} a @param {import("herdr").SpaceInfo} b */
// Lowercased first: this runtime's localeCompare ignores `sensitivity` and puts capitals first.
const byName = (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), undefined, { numeric: true });

// A space's color as the sidebar (void-side) stores it: a theme color name or #rrggbb, default ansi6.
/** @param {Record<string, any>} t @param {string} id */
function spaceColor(t, id) {
  const c = /** @type {Record<string, string> | undefined} */ (shared("space.colors"))?.[id];
  return typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : t[c ?? "ansi6"] ?? t.ansi6;
}

// Named as the pane header (sheet-pane) names it; the program's title goes beside it when different.
/** @param {import("herdr").PaneInfo} p */
function paneLabel(p) {
  const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
  const label = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
  return { label, detail: title && title !== label ? title : null };
}

/** The program's icon, as the pane header draws it. @param {any} prog @param {any} color */
function icon(prog, color) {
  if (!prog?.icon) return div().size(14).flex_none();
  return prog.tint ? svg(prog.icon).size(14).flex_none().text_color(color) : image(prog.icon).w(14).h(14).flex_none();
}

/** Agent status at the row's end: spinner while working, a dot when blocked or done. @param {Record<string, any>} t @param {string | null} st */
function status(t, st) {
  if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
  if (st === "blocked" || st === "done") return div().size(7).flex_none().rounded_full().bg(t[st]);
  return div();
}

export class Pick {
  /** @param {any} cx */
  constructor(cx) {
    this.jump = props()?.pick === "jump";
    this.at = 0;
    this.filter = "";
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  /** @param {string[]} pair */
  choices(pair) {
    // The current space is listed too, so it can be toggled in or out of the pair.
    // Alphabetical; with a filter, score wins and ties stay alphabetical (sort is stable).
    // The pair's spaces go first either way.
    const all = [...spaces()].sort(byName);
    const list = this.filter ? all
      .map((s) => ({ s, score: fuzzy(this.filter, s.name) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.s) : all;
    if (this.jump) return list;
    return list.sort((a, b) => Number(pair.includes(b.id)) - Number(pair.includes(a.id)));
  }

  /** Jump rows: spaces by name (or best score), each followed by its terminal panes.
   *  A matching space keeps all its panes; otherwise only its matching panes show.
   *  `hit` marks rows the filter matched, so the cursor starts on the first one. @returns {Row[]} */
  jumpRows() {
    const all = panes().filter((p) => p.terminal);
    const groups = [...spaces()].sort(byName).map((s) => {
      const tabs = s.tabs.map((x) => x.id);
      const kids = all.filter((p) => tabs.includes(p.tab)).map((p) => ({ s, p, ...paneLabel(p) }));
      if (!this.filter) return { rows: [{ s, hit: true }, ...kids], score: 0 };
      const own = fuzzy(this.filter, s.name);
      const hits = kids
        .map((k) => ({ ...k, score: fuzzy(this.filter, `${k.label} ${k.detail ?? ""}`) }))
        .filter((k) => k.score >= 0)
        .sort((a, b) => b.score - a.score)
        .map((k) => ({ ...k, hit: true }));
      const shown = own >= 0 ? kids.map((k) => ({ ...k, hit: hits.some((h) => h.p === k.p) })) : hits;
      return { rows: [{ s, hit: own >= 0 }, ...shown], score: Math.max(own, ...hits.map((h) => h.score)) };
    });
    return groups.filter((g) => g.score >= 0).sort((a, b) => b.score - a.score).flatMap((g) => g.rows);
  }

  /** @param {Row | undefined} r */
  go(r) {
    if (!r) return;
    closeOverlay(props().overlay);
    if (r.p) run("pane.focus", { pane: r.p.pane });
    else run("space.select", { id: r.s.id });
  }

  /** The pair's spaces that are still open. @returns {string[]} */
  pair() {
    const ids = spaces().map((s) => s.id);
    const p = shared("last-space.pair");
    return Array.isArray(p) ? p.filter((id) => ids.includes(id)) : [];
  }

  /** @param {import("herdr").SpaceInfo | undefined} s @param {boolean} [other] replace pair[1], not pair[0] */
  toggle(s, other = false) {
    if (!s) return;
    const p = this.pair();
    const keep = other && p.length === 2 ? [p[0]] : p;
    const next = p.includes(s.id) ? p.filter((id) => id !== s.id) : [...keep, s.id].slice(-2);
    setShared("last-space.pair", next);
    // The row moves when pinned or unpinned; keep the cursor on it.
    this.at = this.choices(next).findIndex((x) => x.id === s.id);
    this.reveal = true;
  }

  /** What Enter does to row `s`. @param {import("herdr").SpaceInfo} s @param {string[]} pair */
  hint(s, pair) {
    if (this.jump) return "↵ jump";
    if (pair.includes(s.id)) return "↵ remove";
    if (pair.length < 2) return "↵ add";
    const name = (/** @type {string} */ id) => spaces().find((x) => x.id === id)?.name;
    return `↵ replace ${name(pair[0])} · ⇧↵ replace ${name(pair[1])}`;
  }

  /** A space row. @param {Record<string, any>} t @param {Row} r @param {number} i @param {string[]} pair */
  spaceRow(t, r, i, pair) {
    const s = r.s;
    return h_flex().id(`lsp-${s.id}`).h(30).px(10).items_center().rounded(6).cursor_pointer()
      .text_color(t.foreground)
      // Some themes (nord-dark) make hover and selected the same color as popover.
      .when(i === this.at, (el) => el.bg(/** @type {any} */ (`${t.accent}40`)))
      .hover((st) => st.bg(t.input))
      .on_click(() => (this.jump ? this.go(r) : this.toggle(s)))
      .child(h_flex().w(18).flex_none().child(div().size(8).rounded_full().bg(spaceColor(t, s.id))))
      .child(div().flex_1().truncate().child(s.name))
      .when(s.active, (el) => el.child(div().text_size(11).text_color(t.dim).mr(8).child("current")))
      .child(div().text_size(11).text_color(t.dim).child(s.machine ?? ""))
      // What Enter does to this row.
      .when(i === this.at, (el) => el.child(div().ml(8).text_size(11).text_color(t.dim).child(this.hint(s, pair))))
      // Last, in a fixed slot, so the check stays put as the hint comes and goes.
      .when(!this.jump, (el) => el.child(div().w(14).ml(8).flex_none().text_color(t.accent).child(pair.includes(s.id) ? "✓" : "")));
  }

  /** An indented pane row of the jump list. @param {Record<string, any>} t @param {Row} r @param {number} i */
  paneRow(t, r, i) {
    const p = /** @type {import("herdr").PaneInfo} */ (r.p);
    return h_flex().id(`lsp-${p.pane}`).h(28).pl(38).pr(10).gap(8).items_center().rounded(6).cursor_pointer()
      .text_color(t.foreground)
      .when(i === this.at, (el) => el.bg(/** @type {any} */ (`${t.accent}40`)))
      .hover((st) => st.bg(t.input))
      .on_click(() => this.go(r))
      .child(icon(p.program, t.muted))
      .child(div().flex_none().max_w(220).truncate().child(r.label ?? ""))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.detail ?? ""))
      .child(status(t, p.status))
      .when(i === this.at, (el) => el.child(div().ml(8).text_size(11).text_color(t.dim).child("↵ jump")));
  }

  render() {
    // theme() is typed as plain strings; the color setters want `#...`.
    const t = /** @type {Record<string, any>} */ (theme());
    const pair = this.pair();
    /** @type {Row[]} */
    const list = this.jump ? this.jumpRows() : this.choices(pair).map((s) => ({ s }));
    // -1 after the filter changes: the first row it matched.
    if (this.at < 0) this.at = list.findIndex((r) => r.hit);
    if (this.reveal) this.scroll.scroll_to_item(Math.max(0, this.at));
    this.reveal = false;
    this.at = Math.max(0, Math.min(this.at, list.length - 1));
    return v_flex()
      .id("last-space-pick")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = e.modifiers;
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "enter") {
          if (this.jump) this.go(list[this.at]);
          else this.toggle(list[this.at]?.s, m.shift);
        }
        else if (e.key === "down" || e.key === "up") {
          if (list.length) this.at = (this.at + (e.key === "down" ? 1 : list.length - 1)) % list.length;
        } else if (e.key === "backspace") {
          this.filter = m.platform || m.alt ? "" : this.filter.slice(0, -1);
          this.at = -1;
        } else if (e.key_char && !m.platform && !m.control) {
          this.filter += e.key_char;
          this.at = -1;
        } else return;
        this.reveal = true;
        cx.stop_propagation();
        cx.notify();
      })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .rounded(16)
      .border_1()
      .border_color(t.border)
      .overflow_hidden()
      .text_size(13)
      .child(
        h_flex().flex_none().items_center().justify_between()
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(this.jump ? "Jump to…" : "Toggle between…"))
          .when(!this.jump, (el) => el.child(div().text_size(11).text_color(t.dim).child(`${pair.length}/2 selected`))),
      )
      .child(
        h_flex().h(32).flex_none().px(10).items_center().rounded(8).border_1()
          .border_color(t.accent).bg(t.background)
          .child(div().text_color(t.foreground).child(this.filter))
          .child(div().text_color(t.accent).child("▏"))
          .when(!this.filter, (el) => el.child(div().text_color(t.dim).child(this.jump ? "Filter spaces, agents and panes…" : "Filter spaces…"))),
      )
      .child(
        v_flex().id("lsp-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).gap(2).children(
          list.length
            ? list.map((r, i) => (r.p ? this.paneRow(t, r, i) : this.spaceRow(t, r, i, pair)))
            : [div().text_color(t.muted).child(this.filter ? "No matches." : "No spaces open.")],
        ),
      )
      .child(div().h(1).flex_none().bg(t.border))
      .child(
        h_flex().flex_none().gap(12).text_size(11).children(
          [["type", "filter"], ["↑/↓", "move"], ["enter", this.jump ? "jump" : "toggle"], ["esc", "close"]].map(([k, label]) =>
            h_flex().gap(4).child(div().text_color(t.accent).child(k)).child(div().text_color(t.dim).child(label))),
        ),
      );
  }
}
