import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { auth } from './firebaseClient';
import useFirebaseUser from './useFirebaseUser';
import { ElectionId } from './model/models';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

/**
 * Whether this browser will get a "Results are in" notification for an election.
 * - `unsupported`: no Web Push here. On an iPhone or iPad that means the site is open in Safari
 *   rather than as the installed Home Screen app (see `isIosOutsideInstalledApp`).
 * - `denied`: the person blocked notifications for this site in their browser.
 */
export type ResultsNotificationState = 'unsupported' | 'denied' | 'off' | 'on';

export function pushIsSupported(): boolean {
  return typeof window !== 'undefined' &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** iOS only offers Web Push to sites added to the Home Screen and opened from there. */
export function isIosOutsideInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac, but Macs don't have touch screens.
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

async function authorizedPost<T>(path: string, body: unknown): Promise<T> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('You must be signed in to complete that action.');
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let message = "Notifications couldn't be changed. Try again.";
    try {
      const error = await response.json();
      if (typeof error?.message === 'string' && error.message) message = error.message;
    } catch {
      // Keep the generic message.
    }
    throw new Error(message);
  }
  return response.json();
}

async function fetchPublicKey(): Promise<string> {
  const response = await fetch(`${BASE_URL}push/public-key`);
  if (!response.ok) throw new Error("Notifications aren't available right now.");
  return (await response.json()).publicKey;
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const view = new Uint8Array(a);
  return view.every((byte, i) => byte === b[i]);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

/**
 * What a tap on "Notify me" needs, loaded before the tap. Safari (and Apple's docs) require
 * `pushManager.subscribe()` to be called straight from the tap's event handler, so nothing may be
 * awaited between the tap and that call.
 */
export interface PushReady {
  registration: ServiceWorkerRegistration;
  applicationServerKey: Uint8Array<ArrayBuffer>;
}

export interface ResultsNotificationStatus {
  state: ResultsNotificationState;
  /** Set while turning on is possible (state `off`). */
  ready?: PushReady;
}

async function fetchStatus(electionId: ElectionId): Promise<ResultsNotificationStatus> {
  if (!pushIsSupported()) return { state: 'unsupported' };
  if (Notification.permission === 'denied') return { state: 'denied' };
  const [registration, publicKey] = await Promise.all([navigator.serviceWorker.ready, fetchPublicKey()]);
  const applicationServerKey = base64UrlToBytes(publicKey);
  const ready = { registration, applicationServerKey };
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made for another server key can't receive our notifications. Drop it now, so a
  // tap can subscribe again without awaiting anything first.
  if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription || Notification.permission !== 'granted') return { state: 'off', ready };
  const { subscribed } = await authorizedPost<{ subscribed: boolean }>(
    `elections/notifications/status?electionId=${electionId}`,
    { endpoint: subscription.endpoint },
  );
  return subscribed ? { state: 'on' } : { state: 'off', ready };
}

/**
 * Call this synchronously in the tap handler. `subscribe()` shows the browser's permission prompt
 * when needed (Safari, Chrome and Firefox all prompt from it), and reuses the browser's existing
 * subscription for the same key.
 */
export function startSubscribing({ registration, applicationServerKey }: PushReady): Promise<PushSubscription> {
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

/** Finishes turning on: [subscribing] is the promise from [startSubscribing]. */
async function turnOn(electionId: ElectionId, subscribing: Promise<PushSubscription>): Promise<ResultsNotificationStatus> {
  let subscription: PushSubscription;
  try {
    subscription = await subscribing;
  } catch (error) {
    // Blocked, or the prompt was dismissed (ask again on the next tap).
    if (Notification.permission === 'denied') return { state: 'denied' };
    if (error instanceof DOMException && error.name === 'NotAllowedError') throw new Error('Notifications weren\'t allowed. Tap to try again.');
    throw error;
  }
  await authorizedPost(`elections/notifications/subscribe?electionId=${electionId}`, subscription.toJSON());
  return { state: 'on' };
}

async function turnOff(electionId: ElectionId): Promise<ResultsNotificationStatus> {
  const subscription = await currentSubscription();
  // The browser's subscription is shared by every election, so only this election's is removed.
  if (subscription) {
    await authorizedPost(`elections/notifications/unsubscribe?electionId=${electionId}`, { endpoint: subscription.endpoint });
  }
  const registration = await navigator.serviceWorker.ready;
  return { state: 'off', ready: { registration, applicationServerKey: base64UrlToBytes(await fetchPublicKey()) } };
}

const stateKey = (electionId: ElectionId, uid: string | undefined) => ['results-notification', electionId, uid];

export function useResultsNotificationState(electionId: ElectionId) {
  const { status, user } = useFirebaseUser();
  return useQuery({
    queryKey: stateKey(electionId, user?.uid),
    queryFn: () => fetchStatus(electionId),
    enabled: status === 'authenticated',
    retry: 1,
  });
}

export function useToggleResultsNotification(electionId: ElectionId) {
  const queryClient = useQueryClient();
  const { user } = useFirebaseUser();
  return useMutation({
    mutationFn: (change: { on: true; subscribing: Promise<PushSubscription> } | { on: false }) =>
      change.on ? turnOn(electionId, change.subscribing) : turnOff(electionId),
    onSuccess: (state) => queryClient.setQueryData(stateKey(electionId, user?.uid), state),
  });
}
