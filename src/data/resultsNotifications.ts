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

async function fetchState(electionId: ElectionId): Promise<ResultsNotificationState> {
  if (!pushIsSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const subscription = await currentSubscription();
  if (!subscription) return 'off';
  const { subscribed } = await authorizedPost<{ subscribed: boolean }>(
    `elections/notifications/status?electionId=${electionId}`,
    { endpoint: subscription.endpoint },
  );
  return subscribed ? 'on' : 'off';
}

/**
 * Subscribes this browser to the election's results. [permission] is the pending
 * `Notification.requestPermission()`, started in the click handler itself: Safari only shows the
 * prompt in direct response to a tap.
 */
async function turnOn(electionId: ElectionId, permission: Promise<NotificationPermission>): Promise<ResultsNotificationState> {
  const granted = await permission;
  if (granted === 'denied') return 'denied';
  if (granted !== 'granted') return 'off'; // dismissed: ask again next tap
  const [registration, publicKey] = await Promise.all([navigator.serviceWorker.ready, fetchPublicKey()]);
  const applicationServerKey = base64UrlToBytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made for another server key can't receive our notifications.
  if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  await authorizedPost(`elections/notifications/subscribe?electionId=${electionId}`, subscription.toJSON());
  return 'on';
}

async function turnOff(electionId: ElectionId): Promise<ResultsNotificationState> {
  const subscription = await currentSubscription();
  // The browser's subscription is shared by every election, so only this election's is removed.
  if (subscription) {
    await authorizedPost(`elections/notifications/unsubscribe?electionId=${electionId}`, { endpoint: subscription.endpoint });
  }
  return 'off';
}

const stateKey = (electionId: ElectionId, uid: string | undefined) => ['results-notification', electionId, uid];

export function useResultsNotificationState(electionId: ElectionId) {
  const { status, user } = useFirebaseUser();
  return useQuery({
    queryKey: stateKey(electionId, user?.uid),
    queryFn: () => fetchState(electionId),
    enabled: status === 'authenticated',
    retry: 1,
  });
}

export function useToggleResultsNotification(electionId: ElectionId) {
  const queryClient = useQueryClient();
  const { user } = useFirebaseUser();
  return useMutation({
    mutationFn: (change: { on: true; permission: Promise<NotificationPermission> } | { on: false }) =>
      change.on ? turnOn(electionId, change.permission) : turnOff(electionId),
    onSuccess: (state) => queryClient.setQueryData(stateKey(electionId, user?.uid), state),
  });
}
