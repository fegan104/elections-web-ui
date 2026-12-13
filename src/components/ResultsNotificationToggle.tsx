'use client';
import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import { TextButton } from "@/components/Buttons";
import CircularProgress from "@/components/CircularProgress";
import { ElectionId } from "@/data/model/models";
import {
  isIosOutsideInstalledApp,
  startSubscribing,
  useResultsNotificationState,
  useToggleResultsNotification,
} from "@/data/resultsNotifications";

/**
 * Lets a signed-in voter or admin ask for a push notification when the election closes. The
 * browser's permission prompt only appears after they tap the button, never on page load.
 */
export function ResultsNotificationToggle({ electionId }: { electionId: ElectionId }) {
  const { data: status, isPending } = useResultsNotificationState(electionId);
  const state = status?.state;
  const toggle = useToggleResultsNotification(electionId);
  const [iosHint, setIosHint] = useState(false);
  useEffect(() => setIosHint(isIosOutsideInstalledApp()), []);

  if (isPending || state == null) return null;

  if (state === "unsupported") {
    if (!iosHint) return null;
    return (
      <Note icon={<Bell size={20} aria-hidden="true" />}>
        To get notified when results are in, add this app to your Home Screen (tap Share, then Add to
        Home Screen) and open it from there.
      </Note>
    );
  }

  if (state === "denied") {
    return (
      <Note icon={<BellOff size={20} aria-hidden="true" />}>
        Notifications are blocked for this site. Allow them in your browser settings to hear when results are in.
      </Note>
    );
  }

  const error = toggle.error ? <p role="alert" className="text-sm text-error">{toggle.error.message}</p> : null;

  if (state === "on") {
    return (
      <div className="space-y-1">
        <div role="status" className="flex items-center gap-3 rounded-md bg-surface-container px-3 py-2">
          <BellRing size={20} aria-hidden="true" className="shrink-0 text-primary" />
          <span className="flex-1 text-sm">We&apos;ll notify you when results are in.</span>
          <TextButton onClick={() => toggle.mutate({ on: false })} disabled={toggle.isPending}>
            {toggle.isPending ? <CircularProgress size={20} /> : "Turn off"}
          </TextButton>
        </div>
        {error}
      </div>
    );
  }

  const ready = status?.ready;
  const turnOn = () => {
    if (!ready) return;
    // Subscribe in the tap itself, with nothing awaited first: Safari only allows the permission
    // prompt (and the subscription) straight from a user gesture.
    const subscribing = startSubscribing(ready);
    toggle.mutate({ on: true, subscribing });
  };

  return (
    <div className="space-y-1">
      <TextButton className="w-full ring-1 gap-2" onClick={turnOn} disabled={toggle.isPending || !ready}>
        {toggle.isPending ? <CircularProgress size={20} /> : <Bell size={18} aria-hidden="true" />}
        Notify me when results are in
      </TextButton>
      {error}
    </div>
  );
}

function Note({ icon, children }: { icon: React.ReactNode, children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-3 rounded-md bg-surface-container px-3 py-2 text-sm text-on-surface-variant">
      <span className="shrink-0 mt-0.5">{icon}</span>
      <span>{children}</span>
    </p>
  );
}
