// A key binding as Herdr's menus show it ("cmd-shift-n" -> "⇧⌘N" on macOS, "Ctrl ⇧ N" elsewhere).
// Copied from Herdr's sheet-side menus.js (version 0.1.19, Apache-2.0).

/** @param {string | undefined} keys @param {boolean} mac */
export function formatShortcut(keys, mac) {
  /** @type {Record<string, string>} */
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parsed = parseStroke(stroke, modifier);
    if (!parsed) { return stroke; }
    const { held, key } = parsed;
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

/** @param {string} text */
const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

/**
 * One stroke ("cmd-shift-n") as its held modifiers and key; null when it isn't one Herdr would show.
 * @param {string} stroke @param {Map<string, string>} modifier @returns {{ held: Set<string>, key: string } | null}
 */
function parseStroke(stroke, modifier) {
  const parts = stroke.split("-");
  /** @type {Set<string>} */
  const held = new Set();
  /** @type {string | undefined} */
  let key;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const lower = lowerAscii(part);
    const mod = modifier.get(lower);
    if (mod) {
      held.add(mod);
    } else if (i === parts.length - 1) {
      if (/^[A-Z]$/.test(part)) { held.add("shift"); }
      key = lower;
    } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
      key = "-";
      break;
    } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
      key = part;
      i++;
    } else {
      return null;
    }
  }
  // A modifier-only stroke presses the first held key in GPUI's priority order.
  if (key === undefined) {
    key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
    if (key === undefined) { return null; }
    held.delete(key);
  }
  return { held, key };
}
