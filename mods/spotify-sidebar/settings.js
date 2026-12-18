// The settings dialog: the same mod opened as an overlay with props { view: "settings" }.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, notify, openOverlay, props, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */

// Registered on the app in Spotify's dashboard; sign-in listens here.
export const REDIRECT_URI = "http://127.0.0.1:43117/callback";
const directory = () => appHome() + "/data/spotify-sidebar";
export const configFile = () => directory() + "/config.json";

/** @param {string} id */
export const validClientId = id => /^[0-9a-f]{32}$/i.test(id);

/** @param {string | null} text @returns {Record<string, unknown>} */
export function readConfig(text) {
  if (text === null) return {};
  let config;
  try { config = JSON.parse(text); }
  catch { throw new Error("config.json is not valid JSON."); }
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("config.json is not a JSON object.");
  return config;
}

export function openSettings() {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "settings" }, width: 440, height: 300 });
}

/**
 * The dialog's state, made in the view's init.
 * @param {Context} cx
 */
export function settingsState(cx) {
  const s = {
    field: InputState.new({ placeholder: "32-character Client ID" }),
    error: "",
    saving: false,
    copied: false,
  };
  s.field.on("submit", (_e, cx) => saveSettings(s, cx));
  s.field.focus();
  cx.spawn(async cx => {
    try {
      const id = readConfig(await readTextFile(configFile())).client_id;
      if (typeof id === "string" && validClientId(id) && !s.field.value()) s.field.set_value(id);
    } catch (e) { s.error = String(e instanceof Error ? e.message : e); }
    cx.notify();
  });
  return s;
}

/** @param {ReturnType<typeof settingsState>} s @param {Context} cx */
function saveSettings(s, cx) {
  const id = s.field.value().trim();
  if (!validClientId(id)) { s.error = "A Client ID is 32 letters and digits (0–9, a–f)."; cx.notify(); return; }
  if (s.saving) return;
  s.saving = true;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      await fs.mkdir(directory(), { recursive: true });
      const text = await readTextFile(configFile());
      const config = { ...readConfig(text), client_id: id };
      await writeTextFile(configFile(), JSON.stringify(config, null, 2) + "\n", text);
      s.field.blur();
      closeOverlay(props().overlay);
      notify({ title: "Spotify", body: "Saved the Client ID.", timeout: 1800 });
    } catch (e) { s.error = String(e instanceof Error ? e.message : e); }
    finally { s.saving = false; cx.notify(); }
  });
}

/** @param {Theme} t @param {string} id @param {string} text @param {(cx: Context) => void} action @param {boolean} [primary] */
function button(t, id, text, action, primary = false) {
  return h_flex().id(id).h(30).px(14).items_center().rounded(6).text_size(12).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).hover(h => h.opacity(0.88))
    .on_click((_e, cx) => action(cx)).child(text);
}

/** @param {ReturnType<typeof settingsState>} s @param {Theme} t */
export function settingsView(s, t) {
  const heading = (/** @type {string} */ text) => div().text_size(12).font_semibold().text_color(t.foreground).child(text);
  const hint = (/** @type {string} */ text) => div().text_size(11).text_color(t.muted).child(text);
  return v_flex().id("spotify-settings").size_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground)
    .child(h_flex().items_center()
      .child(div().flex_1().text_size(15).font_semibold().child("Spotify settings"))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .child(heading("Client ID"))
    .child(Input.new(s.field).w_full().h(30).px(9).rounded(6).bg(t.background)
      .border_1().border_color(t.input).text_size(13).text_color(t.foreground))
    .child(hint("From your app's Settings at developer.spotify.com/dashboard."))
    .child(heading("Redirect URI"))
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(REDIRECT_URI))
      .child(button(t, "copy-uri", s.copied ? "Copied" : "Copy", cx => {
        cx.write_to_clipboard(REDIRECT_URI);
        s.copied = true;
        cx.notify();
      })))
    .child(hint("Add this exact URI under Redirect URIs in the app's settings."))
    .child(div().flex_1())
    .when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)))
    .child(h_flex().justify_end().gap(8)
      .child(button(t, "cancel", "Cancel", () => { s.field.blur(); closeOverlay(props().overlay); }))
      .child(button(t, "save", s.saving ? "Saving…" : "Save", cx => saveSettings(s, cx), true)));
}
