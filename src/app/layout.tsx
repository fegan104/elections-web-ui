'use client';
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import useFirebaseUser from "@/data/useFirebaseUser";
import { auth, signOut } from "@/data/firebaseClient"
import { TextButton, TonalButton } from "@/components/Buttons";
import { Archive, PlusCircle, UserCircle, Vote } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { QueryProvider } from "@/components/QueryProvider";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { AUTH_HINT_SCRIPT } from "@/data/authHint";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The inline script below may add data-auth to <html> before React hydrates.
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: AUTH_HINT_SCRIPT }} />
        <title>cascade-elections</title>
        <link rel="preconnect" href="https://apis.google.com" />
        <link rel="preconnect" href="https://firebase.googleapis.com" />

        <meta name="description" content="Fair, proportional elections made simple with ranked-choice voting." />
        <meta name="author" content="Frank Egan" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#3b82f6" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#121318" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-title" content="Cascade" />

        <meta property="og:title" content="cascade-elections." />
        <meta property="og:description" content="Fair, proportional elections made simple with ranked-choice voting." />
        <meta property="og:image" content="og_image.png" />
      </head>
      <body className={`
          ${geistSans.variable} ${geistMono.variable} 
          antialiased bg-background text-foreground font-mono 
          h-full overflow-hidden flex flex-col`}>

        <QueryProvider>
          <Scaffold>
            {children}
          </Scaffold>
        </QueryProvider>
        <ServiceWorkerRegistrar />

      </body>
    </html>
  );
}

function Scaffold({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="overflow-hidden flex flex-col h-full">
      <TopAppBar />

      <div className="flex flex-1 overflow-hidden">
        <div className="hidden md:flex flex-col sm:hidden">
          <SideBar />
        </div>

        <div className="flex flex-1 flex-col min-w-0">
          <div className="flex-1 overflow-y-auto p-4 ring-foreground ring-1 rounded-2xl m-4" style={{ "scrollbarWidth": "none" }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

const TopAppBar = () => {
  const { status, user } = useFirebaseUser();

  const handleSignOut = () => {
    signOut(auth)
  }

  const loading = status == "loading"

  return (
    <div className="sticky w-full flex flex-row flex-shrink-0 align-middle justify-end px-4 pt-2 mt-2 items-center space-x-2">
      <h4 className="flex-1 justify-start">
        <Link href="/">
          cascade-elections
        </Link>
      </h4>
      {/* While auth restores, the sign-in hint picks which set shows (see Home in page.tsx). */}
      {status != "unauthenticated" && (
        <div className={`flex items-center space-x-2 ${loading ? "signed-in-only" : ""}`}>
          <TonalButton onClick={handleSignOut}>
            Sign Out
          </TonalButton>
          <Link href="/profile">
            <Avatar
              src={user?.photoURL ?? null}
              alt={user?.displayName || "Profile"}
              className="ring-1 size-10"
              fallback={<UserCircle aria-label={user?.displayName || "Profile"} className="size-10 rounded-full" />}
            />
          </Link>
        </div>
      )}
      {status != "authenticated" && (
        <div className={`flex items-center space-x-2 ${loading ? "signed-out-only" : ""}`}>
          <Link href="/sign-in">
            <TextButton>Sign In</TextButton>
          </Link>
          <Link href="/sign-up">
            <TextButton>Sign Up</TextButton>
          </Link>
        </div>
      )}
    </div>
  );
};

const SideBar = () => {
  const { status } = useFirebaseUser();

  return (
    <div className="p-4 justify-items-center">
      <Link href="/create-election">
        <TonalButton><PlusCircle size={24} className="pe-1" /> Create an Election</TonalButton>
      </Link>

      <div className="pt-4 w-full">
        <Link href="/" className="block w-full">
          <TextButton className="w-full !justify-start"><Vote size={18} className="me-2" aria-hidden="true" />View My Elections</TextButton>
        </Link>
      </div>

      {status != "unauthenticated" && (
        <div className={`pt-1 w-full ${status == "loading" ? "signed-in-only" : ""}`}>
          <Link href="/archived" className="block w-full">
            <TextButton className="w-full !justify-start"><Archive size={18} className="me-2" aria-hidden="true" />Archived</TextButton>
          </Link>
        </div>
      )}
    </div>
  )
};