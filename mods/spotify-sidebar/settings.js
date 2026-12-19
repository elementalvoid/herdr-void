// The settings dialog: the same mod opened as an overlay with props { view: "settings" }.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, notify, openOverlay, props, readTextFile, shared, writeTextFile } from "herdr";
import { AUTH_KEY, REDIRECT_URI, api, configFile, readConfig, signIn, signOut, signedIn, validClientId } from "./web.js";
// biome-ignore lint/style/useNodejsImportProtocol: Herdr's mod runtime resolves only bare built-in names ("node:os" fails to load).
import * as fs from "fs/promises";

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {Record<string, import("gpui-kit").Color>} Theme */

const directory = () => `${appHome()}/data/spotify-sidebar`;
/** @param {unknown} e */
const message = e => String(e instanceof Error ? e.message : e);

export function openSettings() {
  openOverlay({ mod: "spotify-sidebar", kind: "dialog", props: { view: "settings" }, width: 440, height: 400 });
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
    /** @type {"unknown" | "out" | "waiting" | "in"} */
    account: "unknown",
    name: "",
    /** The pending sign-in link, for Copy link. */
    link: "",
    /** The AUTH_KEY value `account` was read for. */
    seen: /** @type {unknown} */ (undefined),
  };
  s.field.on("submit", (_e, cx) => saveSettings(s, cx));
  s.field.focus();
  cx.spawn(async cx => {
    try {
      const id = readConfig(await readTextFile(configFile())).client_id;
      if (typeof id === "string" && validClientId(id) && !s.field.value()) { s.field.set_value(id); }
    } catch (e) { s.error = message(e); }
    cx.notify();
  });
  return s;
}

/** @param {string} id */
async function writeClientId(id) {
  await fs.mkdir(directory(), { recursive: true });
  const text = await readTextFile(configFile());
  const config = readConfig(text);
  if (config.client_id === id) { return; }
  await writeTextFile(configFile(), `${JSON.stringify({ ...config, client_id: id }, null, 2)}\n`, text);
}

/** @param {ReturnType<typeof settingsState>} s @param {Context} cx @returns {string | null} The valid ID, or null after showing why not. */
function fieldId(s, cx) {
  const id = s.field.value().trim();
  if (validClientId(id)) { return id; }
  s.error = "A Client ID is 32 letters and digits (0–9, a–f).";
  cx.notify();
  return null;
}

/** @param {ReturnType<typeof settingsState>} s @param {Context} cx */
function saveSettings(s, cx) {
  const id = fieldId(s, cx);
  if (!id || s.saving) { return; }
  s.saving = true;
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      await writeClientId(id);
      s.field.blur();
      closeOverlay(props().overlay);
      notify({ title: "Spotify", body: "Saved the Client ID.", timeout: 1800 });
    } catch (e) { s.error = message(e); }
    finally { s.saving = false; cx.notify(); }
  });
}

// Reads whether a sign-in is saved and whose it is; again whenever AUTH_KEY changes.
/** @param {ReturnType<typeof settingsState>} s @param {Context} cx */
function readAccount(s, cx) {
  cx.spawn(async cx => {
    try {
      if (!await signedIn()) { s.account = "out"; return; }
      s.account = "in";
      const me = await api(cx, "GET", "/me");
      s.name = me?.display_name || me?.id || "";
    } catch (e) { s.error = message(e); }
    finally { cx.notify(); }
  });
}

// open: launch the default browser; otherwise copy the link for another browser or profile.
/** @param {ReturnType<typeof settingsState>} s @param {Context} cx @param {boolean} open */
function startSignIn(s, cx, open) {
  const id = fieldId(s, cx);
  if (!id || s.account === "waiting") { return; }
  s.account = "waiting";
  s.error = "";
  cx.notify();
  cx.spawn(async cx => {
    try {
      await writeClientId(id);
      await signIn(cx, { open, onUrl: url => {
        s.link = url;
        if (!open) { copyLink(s, cx); }
        cx.notify();
      } });
      // The render guard skips a waiting dialog, so read the new account here.
      s.seen = shared(AUTH_KEY);
      readAccount(s, cx);
    } catch (e) {
      s.error = message(e);
      s.account = "out";
    } finally { s.link = ""; cx.notify(); }
  });
}

/** @param {ReturnType<typeof settingsState>} s @param {Context} cx */
function copyLink(s, cx) {
  cx.write_to_clipboard(s.link);
  notify({ title: "Spotify", body: "Copied the sign-in link. Open it in the browser you use for Spotify.", timeout: 2500 });
}

/** @param {Theme} t @param {string} id @param {string} text @param {(cx: Context) => void} action @param {boolean} [primary] */
function button(t, id, text, action, primary = false) {
  return h_flex().id(id).h(30).px(14).items_center().rounded(6).text_size(12).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).hover(h => h.opacity(0.88))
    .on_click((_e, cx) => action(cx)).child(text);
}

/** @param {ReturnType<typeof settingsState>} s @param {Theme} t */
function account(s, t) {
  const row = h_flex().gap(8).items_center();
  const status = (/** @type {string} */ text) => div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(text);
  if (s.account === "in") { return row.child(status(s.name ? `Signed in as ${s.name}` : "Signed in"))
    .child(button(t, "sign-out", "Sign out", cx => { cx.spawn(async () => { await signOut(); }); })); }
  if (s.account === "waiting") { return row.child(status("Finish signing in in your browser…"))
    .when(Boolean(s.link), el => el.child(button(t, "copy-link", "Copy link", cx => copyLink(s, cx)))); }
  return row.child(status(s.account === "out" ? "Not signed in" : "Checking…"))
    .child(button(t, "copy-sign-in", "Copy link", cx => startSignIn(s, cx, false)))
    .child(button(t, "sign-in", "Sign in", cx => startSignIn(s, cx, true), true));
}

/** @param {ReturnType<typeof settingsState>} s @param {Theme} t @param {Context} cx */
export function settingsView(s, t, cx) {
  if (s.seen !== shared(AUTH_KEY) && s.account !== "waiting") {
    s.seen = shared(AUTH_KEY);
    readAccount(s, cx);
  }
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
    .child(heading("Account"))
    .child(account(s, t))
    .child(div().flex_1())
    .when(Boolean(s.error), el => el.child(div().text_size(12).text_color(t.blocked).child(s.error)))
    .child(h_flex().justify_end().gap(8)
      .child(button(t, "cancel", "Cancel", () => { s.field.blur(); closeOverlay(props().overlay); }))
      .child(button(t, "save", s.saving ? "Saving…" : "Save", cx => saveSettings(s, cx), true)));
}
