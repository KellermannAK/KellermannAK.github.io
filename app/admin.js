// Admin mode (owner 13 Dec): extra tools for the owner's accounts only, switched on and off in the
// account panel (default off). For now: section skip buttons in pre-mixed mode (jump to the middle
// of the next / previous section and play on from there). More tools can hang on `TechnoAdmin.on()`.
// The allowed e-mails are stored only as SHA-256 hashes (the site is public). This only hides UI;
// nothing here is a security boundary.
import * as DB from "./db.js";

const HASHES = new Set([
  "505bf7cd438cf7456a23e0ac1a4ce3358ca34309553ca5b94829caae6c754416",
  "1f5a400137e9854bbfef4d8bb2c7fcba797980c0785242969f6b5f7f618fb404",
]);
const KEY = "admin.mode.v1";

let allowed = false;

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function stored() {
  try { return localStorage.getItem(KEY) === "on"; } catch (_) { return false; }
}

const emit = () => window.dispatchEvent(new CustomEvent("adminmode", { detail: { on: api.on() } }));

/** Re-check the signed-in account (confirmed e-mail only). */
async function check() {
  let ok = false;
  try {
    const a = DB.enabled ? await DB.account() : null;
    if (a && !a.anonymous && a.confirmed && a.email && crypto.subtle) {
      ok = HASHES.has(await sha256(a.email.trim().toLowerCase()));
    }
  } catch (_) { ok = false; }
  if (ok !== allowed) {
    allowed = ok;
    emit();
  }
  return ok;
}

const api = {
  /** May this account use the admin mode? */
  allowed: () => allowed,
  /** Admin mode switched on (and allowed). */
  on: () => allowed && stored(),
  set(on) {
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (_) {}
    emit();
  },
  check,
};
window.TechnoAdmin = api;

if (DB.enabled) {
  DB.onAuth(() => check());
  check();
}
export default api;
