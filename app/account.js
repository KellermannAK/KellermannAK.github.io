// Account: a small circle in the top-right corner (person icon, check mark when logged in).
// Clicking it opens a panel to sign in or create an account (e-mail and password), reset a
// forgotten password, set a username, change the password, sign out and switch the usage
// statistics off. Registered users can download songs and mixes.
import * as DB from "./db.js";
import * as Stats from "./stats.js";
import Admin from "./admin.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const PERSON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.6 20c.9-4 4-5.6 7.4-5.6s6.5 1.6 7.4 5.6"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.8l4.2 4.2L18.5 8"/></svg>';

let btn;
let panel;
let state = null;

function build() {
  const main = document.querySelector("main");
  btn = document.createElement("button");
  btn.className = "acc-btn";
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-label", "Account");
  btn.innerHTML = PERSON;
  panel = document.createElement("div");
  panel.className = "acc-panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Account");
  main.prepend(panel);
  main.prepend(btn);

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (panel.hidden) open();
    else close();
  });
  document.addEventListener("click", (e) => {
    // composedPath: a click on a control that re-renders the panel is still inside it.
    const path = e.composedPath ? e.composedPath() : [e.target];
    if (!panel.hidden && !path.includes(panel) && !path.includes(btn)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      close();
      btn.focus();
    }
  });
}

function open() {
  panel.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  renderPanel();
  refresh();
}

function close() {
  panel.hidden = true;
  btn.setAttribute("aria-expanded", "false");
}

/** Update the circle (and the panel if it is open) from the current session. */
async function refresh() {
  const a = await DB.account();
  state = a;
  const loggedIn = !!(a && !a.anonymous);
  btn.classList.toggle("in", loggedIn);
  btn.innerHTML = loggedIn ? CHECK : PERSON;
  btn.title = loggedIn ? `Signed in as ${a.displayName || a.email || "user"}` : "Account";
  btn.setAttribute("aria-label", loggedIn ? "Account, signed in" : "Account, not signed in");
  if (!panel.hidden) renderPanel();
}

let timer = 0;
const refreshSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(refresh, 300);
};

let mode = "signin"; // anonymous panel: "signin" or "register"

function renderPanel() {
  const a = state;
  const msgOld = panel.querySelector("#acc-msg");
  const keepMsg = msgOld ? msgOld.textContent : "";
  const stats = `
    <label class="acc-opt"><input type="checkbox" id="acc-stats" ${Stats.enabled() ? "checked" : ""}>
      <span>Send usage statistics <small>(anonymous, no IP address – see Privacy below)</small></span></label>`;
  const pw = (id, ph, ac) =>
    `<input id="${id}" type="password" autocomplete="${ac}" minlength="8" placeholder="${ph}" aria-label="${ph}">`;
  if (!a) {
    panel.innerHTML = `<p class="acc-line">Connecting …</p>${stats}`;
  } else if (DB.inRecovery()) {
    panel.innerHTML = `
      <p class="acc-line">Choose a new password.</p>
      <div class="seed-row">${pw("acc-pw", "New password", "new-password")}<button class="btn" id="acc-setpw">Save</button></div>
      <p class="label" id="acc-msg"></p>`;
  } else if (a.anonymous) {
    const reg = mode === "register";
    const status = a.pendingEmail
      ? `Confirmation link sent to <b>${esc(a.pendingEmail)}</b> – please click it in the e-mail, then sign in.`
      : reg ? "Create an account to download songs and mixes. Your feedback and favourites move with you."
        : "Sign in to download songs and mixes. Your feedback is saved anyway.";
    panel.innerHTML = `
      <p class="acc-line">${status}</p>
      <div class="acc-form">
        <input id="acc-email" type="email" inputmode="email" autocomplete="email" placeholder="E-mail" aria-label="E-mail">
        ${pw("acc-pw", reg ? "Password (at least 8 characters)" : "Password", reg ? "new-password" : "current-password")}
        <button class="btn" id="acc-go">${reg ? "Create account" : "Sign in"}</button>
      </div>
      <p class="label" style="margin:6px 0 0">${reg
        ? `Already registered? <button class="linkbtn" id="acc-mode">Sign in</button>`
        : `New here? <button class="linkbtn" id="acc-mode">Create an account</button> · <button class="linkbtn" id="acc-forgot">Forgot password?</button>`}</p>
      ${stats}<p class="label" id="acc-msg"></p>`;
  } else {
    panel.innerHTML = `
      <p class="acc-line">Signed in as <b>${esc(a.displayName || a.email || "user")}</b>${a.displayName && a.email ? `<br><small>${esc(a.email)}</small>` : ""}</p>
      <div class="seed-row"><input id="acc-name" maxlength="40" placeholder="Username" aria-label="Username" value="${esc(a.displayName || "")}"><button class="btn" id="acc-save">Save</button></div>
      <div class="seed-row" style="margin-top:6px">${pw("acc-pw", "New password", "new-password")}<button class="btn" id="acc-setpw">Change</button></div>
      <p class="label" style="margin:6px 0 0">Downloads are enabled (<a href="#terms">terms</a>). <button class="linkbtn" id="acc-signout">Sign out</button></p>
      ${Admin.allowed() ? `<label class="acc-opt"><input type="checkbox" id="acc-admin" ${Admin.on() ? "checked" : ""}>
        <span>Admin mode <small>(section skip buttons in pre-mixed mode)</small></span></label>` : ""}
      ${stats}<p class="label" id="acc-msg"></p>`;
  }
  const $ = (id) => panel.querySelector(`#${id}`);
  const msg = (t) => { const m = $("acc-msg"); if (m) m.textContent = t; };
  msg(keepMsg);
  const email = () => (($("acc-email") || {}).value || "").trim();
  const pass = () => ($("acc-pw") || {}).value || "";
  const valid = () => /^\S+@\S+\.\S+$/.test(email());
  const adminBox = $("acc-admin");
  if (adminBox) adminBox.addEventListener("change", (e) => Admin.set(e.target.checked));
  const statsBox = $("acc-stats");
  if (statsBox) statsBox.addEventListener("change", (e) => Stats.setMode(e.target.checked ? "on" : "off"));
  const setPw = $("acc-setpw");
  if (setPw) {
    setPw.addEventListener("click", async () => {
      if (pass().length < 8) return msg("At least 8 characters, please.");
      const r = await DB.setPassword(pass());
      if (r.error) return msg(`Error: ${r.error}`);
      $("acc-pw").value = "";
      await refresh();
      msg("Password saved.");
    });
  }
  if (a && a.anonymous && !DB.inRecovery()) {
    const go = async () => {
      if (!valid()) return msg("Please enter a valid e-mail.");
      if (mode === "register") {
        if (pass().length < 8) return msg("The password needs at least 8 characters.");
        const r = await DB.register(email(), pass());
        msg(r.error ? `Error: ${r.error}` : "Almost done: please confirm the link we sent to your e-mail.");
        refreshSoon();
      } else {
        if (!pass()) return msg("Please enter your password – or click “Forgot password?” if you have none yet.");
        const r = await DB.signIn(email(), pass());
        if (r.error) {
          return msg(/invalid/i.test(r.error)
            ? "E-mail or password is wrong. Registered before passwords existed? Click “Forgot password?” to set one."
            : `Error: ${r.error}`);
        }
        await refresh();
        msg("Signed in.");
      }
    };
    $("acc-go").addEventListener("click", go);
    $("acc-pw").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("acc-mode").addEventListener("click", () => { mode = mode === "register" ? "signin" : "register"; msg(""); renderPanel(); });
    const forgot = $("acc-forgot");
    if (forgot) {
      forgot.addEventListener("click", async () => {
        if (!valid()) return msg("Enter your e-mail above, then click again.");
        const r = await DB.resetPassword(email());
        msg(r.error ? `Error: ${r.error}` : "We sent you a link to set a new password.");
      });
    }
  } else if (a && !a.anonymous && !DB.inRecovery()) {
    $("acc-save").addEventListener("click", async () => {
      const r = await DB.setDisplayName($("acc-name").value);
      if (r.error) return msg(`Error: ${r.error}`);
      await refresh();
      msg("Saved.");
    });
    $("acc-signout").addEventListener("click", async () => {
      await DB.signOut();
      await refresh();
    });
  }
}

if (DB.enabled) {
  build();
  window.addEventListener("adminmode", () => { if (!panel.hidden) renderPanel(); });
  DB.onAuth(() => {
    refreshSoon();
    // Opened from a password-reset e-mail: show the "new password" form right away.
    if (DB.inRecovery() && panel.hidden) setTimeout(open, 350);
  });
  refresh();
}
