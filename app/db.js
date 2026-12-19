// Supabase connection: anonymous session for every visitor, optional account with e-mail and
// password, feedback storage. Disabled (and the site works as before) while no anon key is configured.
const cfg = window.TECHNO_CONFIG || {};
const SDK = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/+esm";
let client = null;
let ready = null;
let token = null; // current access token, kept for requests that cannot await (page close)
let recovery = false; // opened from a password-reset e-mail: the user sets a new password
const listeners = [];
/** Call `f` whenever the sign-in state changes (sign-in, sign-out, confirmed e-mail ...). */
export const onAuth = (f) => listeners.push(f);

export const enabled = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

/** The Supabase client with a session (anonymous if the visitor is not registered). */
export function db() {
  if (!enabled) return Promise.resolve(null);
  if (!ready) {
    ready = (async () => {
      const { createClient } = await import(SDK);
      client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      client.auth.onAuthStateChange((event, session) => {
        token = session ? session.access_token : null;
        if (event === "PASSWORD_RECOVERY") recovery = true;
        listeners.forEach((f) => f(session));
      });
      const { data } = await client.auth.getSession();
      token = data.session ? data.session.access_token : null;
      if (!data.session) {
        const { error } = await client.auth.signInAnonymously({ options: await withCaptcha() });
        if (error) console.warn("anonymous sign-in failed:", error.message);
      }
      return client;
    })().catch((e) => {
      console.warn("database unavailable:", e);
      ready = null;
      return null;
    });
  }
  return ready;
}


// Cloudflare Turnstile (captcha) against bots. Active only when `turnstileSiteKey` is set in
// config.js; tokens are single use, so every sign-in / sign-up / reset asks for a fresh one.
// The widget is invisible for normal visitors and only shows a small check when Cloudflare
// is unsure. Returns undefined when disabled or when the check could not run.
let turnstileLoad = null;
async function captcha() {
  const key = cfg.turnstileSiteKey;
  if (!key) return undefined;
  try {
    turnstileLoad = turnstileLoad || new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = ok;
      s.onerror = fail;
      document.head.appendChild(s);
    });
    await turnstileLoad;
    return await new Promise((resolve) => {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999";
      document.body.appendChild(box);
      let done = false;
      const finish = (t) => {
        if (done) return;
        done = true;
        try { window.turnstile.remove(id); } catch (_) {}
        box.remove();
        resolve(t);
      };
      const id = window.turnstile.render(box, {
        sitekey: key,
        appearance: "interaction-only",
        callback: (t) => finish(t),
        "error-callback": () => finish(undefined),
        "timeout-callback": () => finish(undefined),
      });
      setTimeout(() => finish(undefined), 60000);
    });
  } catch (e) {
    console.warn("captcha unavailable:", e);
    return undefined;
  }
}
const withCaptcha = async (opts = {}) => {
  const captchaToken = await captcha();
  return captchaToken ? { ...opts, captchaToken } : opts;
};

export const accessToken = () => token;
/** True after the visitor opened a password-reset link (until a new password is set). */
export const inRecovery = () => recovery;

/** Store one feedback entry. Returns true on success. */
export async function saveFeedback(e) {
  const c = await db();
  if (!c) return false;
  const row = {
    rating: e.rating,
    comment: e.comment || null,
    where: e.where,
    context: e.ctx || {},
    engine: e.engine || null,
    profile: e.profile || null,
    build: e.build || null,
  };
  const insert = async () => {
    try {
      return (await c.from("feedback").insert(row)).error;
    } catch (err) {
      return err || new Error("network");
    }
  };
  let error = await insert();
  if (error) {
    // Most often an expired session (the phone slept, the token was not refreshed in the
    // background): refresh it, or start a new anonymous one, and try once more.
    try {
      const { data } = await c.auth.refreshSession();
      if (!data || !data.session) await c.auth.signInAnonymously({ options: await withCaptcha() });
    } catch (_) { /* offline: the entry stays on the device and is retried later */ }
    error = await insert();
  }
  if (error) console.warn("feedback not stored:", error.message || error);
  return !error;
}

export async function account() {
  const c = await db();
  if (!c) return null;
  const { data } = await c.auth.getUser();
  const user = data.user;
  if (!user) return { signedIn: false, anonymous: true };
  const { data: profile } = await c.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  return {
    signedIn: true,
    anonymous: !!user.is_anonymous,
    email: user.email || user.new_email || null,
    // the e-mail is confirmed (an unconfirmed address could be anyone's)
    confirmed: !!(user.email && user.email_confirmed_at),
    pendingEmail: user.new_email || null,
    displayName: profile ? profile.display_name : null,
  };
}

const redirect = () => location.origin + location.pathname;
const err = (res) => ({ error: res.error ? res.error.message : null });

/**
 * Create an account with e-mail and password. An anonymous session is upgraded, so earlier
 * feedback and favourites stay with the account. Supabase sends a confirmation e-mail.
 */
export async function register(email, password) {
  const c = await db();
  if (!c) return { error: "Database not available" };
  const { data } = await c.auth.getUser();
  const res = data.user && data.user.is_anonymous
    ? await c.auth.updateUser({ email, password }, { emailRedirectTo: redirect() })
    : await c.auth.signUp({ email, password, options: await withCaptcha({ emailRedirectTo: redirect() }) });
  return err(res);
}

/** Sign in with e-mail and password. */
export async function signIn(email, password) {
  const c = await db();
  if (!c) return { error: "Database not available" };
  return err(await c.auth.signInWithPassword({ email, password, options: await withCaptcha() }));
}

/** Forgotten password (also for accounts from the e-mail-link era): sends a reset link. */
export async function resetPassword(email) {
  const c = await db();
  if (!c) return { error: "Database not available" };
  return err(await c.auth.resetPasswordForEmail(email, await withCaptcha({ redirectTo: redirect() })));
}

/** Set a new password (signed in, or after opening a reset link). */
export async function setPassword(password) {
  const c = await db();
  if (!c) return { error: "Database not available" };
  const res = await c.auth.updateUser({ password });
  if (!res.error) recovery = false;
  return err(res);
}

export async function setDisplayName(name) {
  const c = await db();
  if (!c) return { error: "Database not available" };
  const { data } = await c.auth.getUser();
  const { error } = await c.from("profiles").upsert({ id: data.user.id, display_name: name.trim() || null });
  return { error: error ? error.message : null };
}

/** Sign out and continue anonymously. */
export async function signOut() {
  const c = await db();
  if (!c) return;
  await c.auth.signOut();
  await c.auth.signInAnonymously({ options: await withCaptcha() });
}

window.TechnoDB = { enabled, db, onAuth, accessToken, inRecovery, saveFeedback, account, register, signIn, resetPassword, setPassword, setDisplayName, signOut };
