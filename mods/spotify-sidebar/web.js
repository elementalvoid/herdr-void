// biome-ignore-all lint/style/useNodejsImportProtocol: Herdr's mod runtime resolves only bare built-in names ("node:os" fails to load).
// Spotify Web API: PKCE sign-in, tokens in the macOS Keychain, and one request helper.
// Session state is module scope on purpose: every copy of the mod (panel, dialogs) shares one sign-in.
import { appHome, exec, readTextFile, run, setShared } from "herdr";
// ast-grep-ignore: enforce-node-protocol-js -- Herdr's mod runtime resolves only bare built-in names ("node:os" fails to load).
import { createHash, randomBytes } from "crypto"; // pi-lens-ignore: enforce-node-protocol-js
// ast-grep-ignore: enforce-node-protocol-js -- as above.
import { Buffer } from "buffer"; // pi-lens-ignore: enforce-node-protocol-js

/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {{ clientId: string, access: string, refresh: string, expires: number }} Session */

export const REDIRECT_URI = "http://127.0.0.1:43117/callback";
export const configFile = () => `${appHome()}/data/spotify-sidebar/config.json`;
// Bumped on sign-in/out so every copy re-renders; never holds a token.
export const AUTH_KEY = "spotify-sidebar.auth";
const KEYCHAIN = "herdr-spotify-sidebar";
const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";
const SCOPES = [
  "user-read-playback-state", "user-modify-playback-state", "user-library-read", "user-library-modify",
  "playlist-read-private", "playlist-read-collaborative",
  // Search's suggestions before typing.
  "user-read-recently-played", "user-top-read",
];

/** @type {Session | null | undefined} undefined: not read from the Keychain yet. */
let session;
/** @type {Promise<Session> | null} One refresh at a time, shared by every caller. */
let refreshing = null;
let quotaExceeded = false;

export class SpotifyError extends Error {
  /** @param {"signin" | "forbidden" | "quota" | "rate" | "nodevice" | "http"} kind @param {string} message @param {number} [status] */
  constructor(kind, message, status = 0) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

// Signed in or out: settings dialogs re-read the account (AUTH_KEY), the sidebar re-reads the player.
function authChanged() {
  setShared(AUTH_KEY, Date.now());
  run("spotify-sidebar.refresh");
}

/** @param {string} id */
export const validClientId = id => /^[0-9a-f]{32}$/i.test(id);

/** @param {string | null} text @returns {Record<string, unknown>} */
export function readConfig(text) {
  if (text === null) { return {}; }
  let config;
  try { config = JSON.parse(text); }
  catch { throw new Error("config.json is not valid JSON."); }
  if (!config || typeof config !== "object" || Array.isArray(config)) { throw new Error("config.json is not a JSON object."); }
  return config;
}

async function clientId() {
  const id = readConfig(await readTextFile(configFile())).client_id;
  if (typeof id !== "string" || !validClientId(id)) { throw new SpotifyError("signin", "Add your Client ID in Spotify settings."); }
  return id;
}

/** @param {Uint8Array} bytes */
const base64url = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// ---- Keychain -------------------------------------------------------------------------------
// `security -w <json>` puts the tokens on a command line for a moment. Only processes running as
// this user (or root) can see another process's arguments on macOS, and those can already read the
// item silently with `security find-generic-password -w` (it trusts /usr/bin/security), so this adds
// no exposure. Locking the item to one signed binary would need Keychain APIs a mod can't call.

/** @param {string} id @returns {Promise<Session | null>} */
async function loadSession(id) {
  const r = await exec("security", ["find-generic-password", "-s", KEYCHAIN, "-a", id, "-w"]);
  if (r.code !== 0) { return null; }
  try {
    const s = JSON.parse(r.stdout.trim());
    return s.refresh ? { clientId: id, access: s.access, refresh: s.refresh, expires: s.expires } : null;
  } catch { return null; }
}

/** @param {Session} s */
async function saveSession(s) {
  const json = JSON.stringify({ access: s.access, refresh: s.refresh, expires: s.expires });
  const r = await exec("security", ["add-generic-password", "-U", "-s", KEYCHAIN, "-a", s.clientId, "-w", json]);
  if (r.code !== 0) { throw new Error("Could not save the Spotify sign-in to the Keychain."); }
  session = s;
}

async function forget() {
  let id = session?.clientId;
  if (!id) { try { id = await clientId(); } catch { id = null; } }
  if (id) { await exec("security", ["delete-generic-password", "-s", KEYCHAIN, "-a", id]); }
  session = null;
}

/** Whether a sign-in is saved for the configured Client ID. */
export async function signedIn() {
  if (session === undefined) {
    try { session = await loadSession(await clientId()); }
    catch { session = null; }
  }
  return Boolean(session);
}

// ---- Tokens ---------------------------------------------------------------------------------

/** @param {Record<string, string>} form @param {string} id @param {string} [oldRefresh] */
async function token(form, id, oldRefresh) {
  const r = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...form, client_id: id }).toString(),
  });
  /** @type {any} */
  let body = {};
  try { body = JSON.parse(await r.text()); } catch { /* Reported below. */ }
  if (!r.ok || !body.access_token) {
    // invalid_grant: the refresh token was revoked or expired; only a new sign-in helps.
    if (r.status === 400) { await forget(); authChanged(); }
    throw new SpotifyError("signin", `Sign in to Spotify again${body.error_description ? ` (${body.error_description}).` : "."}`, r.status);
  }
  await saveSession({
    clientId: id,
    access: body.access_token,
    refresh: body.refresh_token ?? oldRefresh,
    expires: Date.now() + (Number(body.expires_in) || 3600) * 1000,
  });
  return session;
}

/** @param {boolean} [force] Refresh even if the access token looks valid (after a 401). */
async function accessToken(force = false) {
  if (!await signedIn()) { throw new SpotifyError("signin", "Sign in to Spotify in Spotify settings."); }
  if (!force && session.expires - Date.now() > 60000) { return session.access; }
  const s = session;
  refreshing ??= token({ grant_type: "refresh_token", refresh_token: s.refresh }, s.clientId, s.refresh)
    .finally(() => { refreshing = null; });
  const fresh = await refreshing;
  return fresh.access;
}

// ---- Sign-in --------------------------------------------------------------------------------

// Answers each connection to the redirect port with a "you can close this tab" page, until one
// is the callback, then prints its request line. A stray connection (a browser's preconnect)
// just loops. pkill drops a listener an abandoned sign-in left behind.
const PAGE = "<!doctype html><meta charset=utf-8><title>Spotify Sidebar</title>" +
  "<p style=\"font:16px system-ui;margin:3em\">Done. You can close this tab and go back to Herdr.</p>";
const LISTEN = [
  "pkill -f 'nc -l 127.0.0.1 43117' 2>/dev/null",
  `resp='HTTP/1.1 200 OK\\r\\nContent-Type: text/html; charset=utf-8\\r\\nConnection: close\\r\\nContent-Length: ${PAGE.length}\\r\\n\\r\\n${PAGE}'`,
  "while :; do",
  "  req=$(printf \"$resp\" | nc -l 127.0.0.1 43117) || exit 1",
  "  line=$(printf '%s' \"$req\" | head -n 1 | tr -d '\\r')",
  "  case \"$line\" in 'GET /callback?'*) printf '%s\\n' \"$line\"; exit 0;; esac",
  "done",
].join("\n");

/**
 * Starts a sign-in, waits up to 5 minutes for the callback, and saves the tokens.
 * `onUrl` gets the sign-in link as soon as it's ready; `open` also opens it in the default browser.
 * @param {Context} cx @param {{ open: boolean, onUrl: (url: string) => void }} how
 */
export async function signIn(cx, { open, onUrl }) {
  const id = await clientId();
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(/** @type {Uint8Array} */ (createHash("sha256").update(verifier).digest()));
  const state = base64url(randomBytes(16));
  const listening = exec("sh", ["-c", LISTEN], { timeout: 300000 });
  await cx.sleep(300);
  const url = `${ACCOUNTS}/authorize?${new URLSearchParams({
    client_id: id, response_type: "code", redirect_uri: REDIRECT_URI, state,
    code_challenge_method: "S256", code_challenge: challenge, scope: SCOPES.join(" "),
  }).toString()}`;
  onUrl(url);
  if (open) {
    const opened = await exec("open", [url]);
    if (opened.code !== 0) { throw new Error("Could not open the browser to sign in. Use Copy link."); }
  }
  let r;
  try { r = await listening; }
  catch { throw new Error("Sign-in timed out. Try again."); }
  if (r.code !== 0) { throw new Error(`Could not listen on 127.0.0.1:43117${r.stderr.trim() ? `: ${r.stderr.trim()}` : "."}`); }
  const query = new URLSearchParams((r.stdout.trim().split(" ")[1] ?? "").split("?")[1] ?? "");
  if (query.get("state") !== state) { throw new Error("Sign-in answer did not match this request. Try again."); }
  const error = query.get("error");
  if (error) { throw new Error(error === "access_denied" ? "Spotify sign-in was declined." : `Spotify sign-in failed: ${error}`); }
  await token({ grant_type: "authorization_code", code: query.get("code") ?? "", redirect_uri: REDIRECT_URI, code_verifier: verifier }, id);
  quotaExceeded = false;
  authChanged();
}

export async function signOut() {
  await forget();
  authChanged();
}

// ---- Requests -------------------------------------------------------------------------------

/** @param {number} status @param {any} error */
function failure(status, error) {
  const reason = error?.reason, text = error?.message;
  if (status === 403) {
    if (reason === "PREMIUM_REQUIRED") { return new SpotifyError("forbidden", "Controlling playback needs Spotify Premium.", status); }
    if (text) { return new SpotifyError("forbidden", `Spotify refused (403): ${text}${reason ? ` [${reason}]` : ""}`, status); }
    return new SpotifyError("forbidden", "Spotify refused (403). Check that your account is on the app's User Management list, " +
      "the app owner has Premium, and you signed in after the latest update (new permissions).", status);
  }
  if (status === 404 && (reason === "NO_ACTIVE_DEVICE" || /device/i.test(text ?? ""))) {
    return new SpotifyError("nodevice", "No active Spotify device. Open Spotify or pick a device.", status);
  }
  if (status === 429) { return new SpotifyError("rate", "Spotify is rate limiting requests. Try again shortly.", status); }
  if (status >= 500) { return new SpotifyError("http", `Spotify is having trouble (${status}). Try again shortly.`, status); }
  return new SpotifyError("http", text ? `Spotify: ${text}` : `Spotify returned ${status}.`, status);
}

/**
 * Calls the Web API. Resolves with the JSON body, or null for an empty answer (204).
 * @param {Context} cx @param {string} method @param {string} path e.g. "/me/player"
 * @param {{ query?: Record<string, string>, body?: unknown }} [options]
 * @returns {Promise<any>}
 */
export async function api(cx, method, path, { query, body } = {}) {
  if (quotaExceeded) { throw quotaError(); }
  const url = API + path + (query ? `?${new URLSearchParams(query).toString()}` : "");
  // A 401 gets one forced token refresh and retry.
  let force = false, refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const r = await send(url, method, body, force);
    force = false;
    const text = await r.text();
    // Some player commands answer 200 with a non-JSON body; nothing in it is needed.
    if (r.ok) { return parseJson(text); }
    if (r.status === 401 && !refreshed) { refreshed = force = true; continue; }
    if (r.status === 401) { await forget(); authChanged(); throw new SpotifyError("signin", "Sign in to Spotify again.", 401); }
    if (r.status === 429 && /quota/i.test(text)) { quotaExceeded = true; throw quotaError(); }
    // shortcut: fetch() exposes no headers, so Retry-After is unreadable; back off 2s, 4s, 8s instead.
    if (r.status === 429 && attempt < 3) { await cx.sleep(2000 * 2 ** attempt); continue; }
    throw failure(r.status, parseJson(text)?.error);
  }
}

/** @param {string} url @param {string} method @param {unknown} body @param {boolean} force */
async function send(url, method, body, force) {
  /** @type {Record<string, string>} */
  const headers = { Authorization: `Bearer ${await accessToken(force)}` };
  /** @type {RequestInit} */
  const init = { method, headers };
  if (body) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return fetch(url, init);
}

/** The JSON in a response body, or null for an empty or non-JSON one. @param {string} text @returns {any} */
function parseJson(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

const quotaError = () => new SpotifyError("quota", "Spotify's request quota for this app is used up. Reload the mod later to try again.", 429);
