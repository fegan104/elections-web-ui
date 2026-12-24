import { useSyncExternalStore } from "react";
import { analyticsEvents, auth } from "./firebaseClient";
import { User } from "firebase/auth";
import { AUTH_HINT_KEY, readAuthHint, writeAuthHint } from "./authHint";

export type AuthState =
  | { status: 'loading'; user: null; anonymousUser?: undefined }
  // Someone who voted without an account has a Firebase anonymous session. The app treats them as
  // signed out everywhere except when voting, so they're `unauthenticated` with an `anonymousUser`.
  | { status: 'unauthenticated'; user: null; anonymousUser: User | null }
  | { status: 'authenticated'; user: User; anonymousUser?: undefined };

const LOADING: AuthState = { status: 'loading', user: null };

/**
 * One app-wide subscription to Firebase Auth. Components that mount after auth has resolved get the
 * current state straight away instead of starting in 'loading' again.
 */
let current: AuthState = LOADING;
const listeners = new Set<() => void>();
let subscribed = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!subscribed) {
    subscribed = true;
    auth.onAuthStateChanged((user) => {
      const account = user?.isAnonymous ? null : user;
      if (account) {
        analyticsEvents.setUserId(account)
        current = { status: 'authenticated', user: account };
      } else {
        current = { status: 'unauthenticated', user: null, anonymousUser: user };
      }
      writeAuthHint(account?.uid ?? null);
      listeners.forEach((l) => l());
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Re-renders everything that shows the signed-in user. Firebase changes the user in place when their
 * name or photo is updated and tells nobody, so call this afterwards.
 */
export function announceUserChange() {
  if (current.status !== 'authenticated') return;
  current = { ...current };
  listeners.forEach((l) => l());
}

const useFirebaseUser = (): AuthState =>
  // The static HTML is rendered as 'loading'; React hydrates with that, then switches to the client value.
  useSyncExternalStore(subscribe, () => current, () => LOADING);

export default useFirebaseUser;

function subscribeToHint(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === AUTH_HINT_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  // Our own writes happen on auth changes, which this also hears.
  const unsubscribe = subscribe(listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    unsubscribe();
  };
}

/**
 * The uid of the user who was signed in last time on this device, or null. Use it only to choose
 * what to show while auth is 'loading'; it is null during server rendering and hydration.
 */
export function useAuthHintUid(): string | null {
  return useSyncExternalStore(subscribeToHint, readAuthHint, () => null);
}
