// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics, logEvent, isSupported, setUserId, Analytics } from "firebase/analytics";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInAnonymously, signOut, User, sendPasswordResetEmail } from "firebase/auth";

/** The app's own domain on Firebase Hosting. */
const APP_HOST = "elections.frankegan.com";

const firebaseConfig = {
  apiKey: "AIzaSyAjc6i6pxqMWTESadK-_Vx987eqsWvxFhA",
  // Google sign-in finishes on <authDomain>/__/auth/handler. On the live site that is our own domain
  // (Firebase Hosting serves the handler there too), so the sign-in result is first-party storage:
  // redirect sign-in keeps working in Safari, in phone browsers that block third-party storage and in
  // the installed app. Anywhere else (localhost, preview channels) falls back to the default domain.
  authDomain: typeof window !== "undefined" && window.location.hostname === APP_HOST
    ? APP_HOST
    : "scottish-stv.firebaseapp.com",
  projectId: "scottish-stv",
  storageBucket: "scottish-stv.firebasestorage.app",
  messagingSenderId: "747477139031",
  appId: "1:747477139031:web:7d1352f5fd395412c5ed12",
  measurementId: "G-FYE3K9VHBR"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Analytics loads in the background. Awaiting it at the top level held up every module that imports
// this file (including auth), so the signed-in state took longer to appear.
const analytics: Promise<Analytics | null> = typeof window === "undefined"
  ? Promise.resolve(null)
  : isSupported().then(yes => yes ? getAnalytics(app) : null).catch(() => null)

type AnalyticsEvents = {
  trackSignIn: () => void;
  trackSignUp: () => void;
  trackVote: () => void;
  trackShare: () => void;
  trackCreateElection: () => void;
  setUserId: (firebaseUser: User) => void;
}

const safeLogEvent = (eventName: string) => {
  void analytics.then((a) => {
    if (a != null) logEvent(a, eventName)
  })
}

const analyticsEvents: AnalyticsEvents = {
  trackSignIn: () => safeLogEvent("sign_in"),
  trackSignUp: () => safeLogEvent("sign_up"),
  trackVote: () => safeLogEvent("vote"),
  trackShare: () => safeLogEvent("share"),
  trackCreateElection: () => safeLogEvent("create_election"),
  setUserId: (firebaseUser) => {
    void analytics.then((a) => {
      if (a != null) setUserId(a, firebaseUser.uid)
    })
  }
}

export { 
  app, 
  auth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signInAnonymously,
  signOut, 
  analyticsEvents,
  sendPasswordResetEmail,
};