/**
 * A "was signed in" hint kept in localStorage, so a returning user's first paint can be their
 * elections instead of the landing page. Firebase restores the real session from IndexedDB a
 * moment later; the hint only decides what to show until then.
 *
 * The hint holds the user's uid (not a token) and is cleared on sign-out.
 */

/** localStorage key for the hint. Also read by the inline script in layout.tsx. */
export const AUTH_HINT_KEY = "cascade.signedInUid";

/** Attribute set on <html> while the hint says the user is signed in. CSS keys off it. */
export const AUTH_HINT_ATTRIBUTE = "data-auth";

/**
 * Runs in <head> before the page paints (and before React loads), so the static HTML shows the
 * right variant on the first frame. See the `.signed-in-only` / `.signed-out-only` rules in
 * globals.css.
 */
export const AUTH_HINT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(AUTH_HINT_KEY)}))document.documentElement.setAttribute(${JSON.stringify(AUTH_HINT_ATTRIBUTE)},"signed-in")}catch(e){}`;

export function readAuthHint(): string | null {
  try {
    return localStorage.getItem(AUTH_HINT_KEY);
  } catch {
    return null;
  }
}

export function writeAuthHint(uid: string | null) {
  try {
    if (uid) localStorage.setItem(AUTH_HINT_KEY, uid);
    else localStorage.removeItem(AUTH_HINT_KEY);
  } catch {
    // Storage blocked (e.g. some private modes): the app still works, just without the shortcut.
  }
  if (uid) document.documentElement.setAttribute(AUTH_HINT_ATTRIBUTE, "signed-in");
  else document.documentElement.removeAttribute(AUTH_HINT_ATTRIBUTE);
}
