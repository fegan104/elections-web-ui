import {
  AuthError,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { analyticsEvents, auth } from "./firebaseClient";

const provider = new GoogleAuthProvider();
// Always show Google's account chooser, so someone with several Google accounts can pick one.
provider.setCustomParameters({ prompt: "select_account" });

/**
 * Phones and the installed app use a full-page redirect. Popups open as a new tab on phones and
 * can't report back at all from an installed app on iOS. Desktop browsers use a popup, which keeps
 * the page (and anything typed into it) where it is.
 */
export function prefersRedirect(): boolean {
  if (typeof window === "undefined") return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const touchOnly = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  return standalone || touchOnly;
}

/** Errors that mean the person backed out, which need no message. */
const CANCELLED = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"]);

/**
 * Signs in with Google. Resolves once signed in (popup) or once the page starts navigating to
 * Google (redirect). Call it straight from a click handler, before any await, or the browser may
 * block the popup.
 */
export async function signInWithGoogle(): Promise<void> {
  if (prefersRedirect()) {
    await signInWithRedirect(auth, provider);
    return;
  }
  try {
    await signInWithPopup(auth, provider);
    analyticsEvents.trackSignIn();
  } catch (error) {
    const code = (error as AuthError)?.code;
    if (code === "auth/popup-blocked") {
      // The browser blocked the popup: go the whole page to Google instead.
      await signInWithRedirect(auth, provider);
      return;
    }
    if (CANCELLED.has(code)) return;
    throw error;
  }
}

/**
 * Finishes a redirect sign-in after Google sends the person back. Does nothing when there was
 * no redirect. The signed-in user also arrives through onAuthStateChanged, so this is only here to
 * surface errors and count the sign-in.
 */
export async function completeGoogleRedirect(): Promise<void> {
  const result = await getRedirectResult(auth);
  if (result != null) analyticsEvents.trackSignIn();
}

/** A sentence for a failed Google sign-in. */
export function googleSignInErrorMessage(error: unknown): string {
  switch ((error as AuthError)?.code) {
    case "auth/network-request-failed":
      return "Couldn't reach Google. Check your connection and try again.";
    case "auth/account-exists-with-different-credential":
      return "This email already has an account. Sign in with your password instead.";
    case "auth/operation-not-allowed":
    case "auth/unauthorized-domain":
      return "Google sign-in isn't available right now.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    default:
      return "Couldn't sign in with Google. Please try again.";
  }
}
