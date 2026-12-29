// The gcal Calendar button, drawn before Files. Mods can't import each other, so this mirrors
// gcal's renderButton and reads what gcal's poller publishes in shared("gcal.data").
// A gcal block must stay in the layout (0px in void) or the data never loads.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared, theme, run } from "herdr";

const SOON_MS = 10 * 60_000; // gcal.js SOON_MS
const URGENT_MS = 60_000; // gcal main.js URGENT_MS
/** @param {any} _e @param {any} cx */
const stop = (_e, cx) => cx.stop_propagation();
/** @param {number} ms */
const time = (ms) => {
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`;
};

export function calendarButton() {
  const t = /** @type {any} */ (theme());
  const d = /** @type {any} */ (shared("gcal.data"));
  const now = Date.now();
  const primary = /** @type {any} */ (shared("gcal.settings"))?.primary;
  // gcal's primaryOnly + meetings: the primary calendar's meetings you haven't declined.
  /** @type {any[]} */
  const today = (d?.events ?? []).filter((/** @type {any} */ e) => e.calendar === primary && !e.declined && !e.allDay);
  const upcoming = today.filter((e) => e.start > now);
  const soon = upcoming.find((e) => e.start - now <= SOON_MS);
  const urgent = upcoming.some((e) => e.start - now <= URGENT_MS);
  const left = today.filter((e) => e.end > now).length;
  let tip = `${left} of ${today.length} meetings left today`;
  if (upcoming[0]) tip += `. Next: ${upcoming[0].title} at ${time(upcoming[0].start)}`;
  if (d?.error) tip = d.error;
  let bg = left > 0 ? t.accent : t.raised;
  let fg = left > 0 ? t.accent_foreground : t.muted;
  let color = t.muted;
  if (soon) { bg = t.ansi3; fg = t.background; color = t.ansi3; }
  if (urgent) { bg = t.ansi1; color = t.ansi1; }
  return h_flex().id("gcal-button").h(28).px(9).mr(4).gap(6).items_center().rounded(7).relative()
    .text_size(12.5).text_color(color).hover((st) => st.bg(t.hover).text_color(t.foreground))
    .accessibility_label("Calendar").tooltip(tip).on_mouse_down("left", stop)
    .on_click(() => run("mod.open", { name: "gcal" }))
    .child(svg("mods/gcal/calendar.svg").size(14))
    .child("Calendar")
    .child(div().px(6).h(16).rounded(8).flex().items_center().text_size(11).bg(bg).text_color(fg)
      .when(urgent, (el) => el.loop("opacity", { from: 0.25, to: 1, period: 800 }))
      .child(String(left)))
    .when(!!d?.error, (el) => el.child(div().absolute().top(3).right(3).size(6).rounded(3).bg(t.ansi1)));
}
