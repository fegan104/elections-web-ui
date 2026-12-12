'use client';
import { useEffect, useState } from "react";
import { completeGoogleRedirect, googleSignInErrorMessage, signInWithGoogle } from "@/data/googleSignIn";
import { ErrorMessage } from "./ErrorMessage";

/** Google's four-color "G" mark. */
const GoogleLogo = () => (
  <svg aria-hidden="true" viewBox="0 0 48 48" className="size-[18px]">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/**
 * A Material outlined button that signs in (or signs up) with Google, plus its error message.
 * Also finishes a redirect sign-in when Google sends a phone or installed-app user back here.
 */
export function GoogleSignInButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    completeGoogleRedirect().catch((e) => setError(googleSignInErrorMessage(e)));
  }, []);

  const onClick = () => {
    setError(null);
    setPending(true);
    // Called straight from the click so the browser allows the popup.
    signInWithGoogle()
      .catch((e) => setError(googleSignInErrorMessage(e)))
      .finally(() => setPending(false));
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="
          w-full h-10 px-6 inline-flex items-center justify-center gap-3
          rounded-full ring-1 ring-outline text-on-surface font-medium text-sm
          transition-colors duration-200 hover:bg-on-surface/[0.08]
          focus:outline-none focus-visible:ring-2 focus-visible:ring-primary
          disabled:opacity-40 disabled:cursor-not-allowed
        "
      >
        <GoogleLogo />
        Continue with Google
      </button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </div>
  );
}

/** "or" between the Google button and the email form. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-4 text-on-surface-variant text-sm" role="separator" aria-label="or">
      <div className="h-px flex-1 bg-outline-variant" />
      or
      <div className="h-px flex-1 bg-outline-variant" />
    </div>
  );
}
