'use client'
import FloatingActionButton, { TextButton, TonalButton } from "@/components/Buttons";
import useFirebaseUser from "@/data/useFirebaseUser";
import { Archive, CirclePlus } from "lucide-react";
import { ElectionsView } from "@/components/ElectionsView";
import Link from "next/link";

export default function Home() {
  const { status } = useFirebaseUser()

  // While Firebase restores the session, render both and let the sign-in hint pick one with CSS
  // (see AUTH_HINT_SCRIPT in layout.tsx). That works in the static HTML before React has loaded,
  // so a returning user never sees the landing page flash. Each keeps its place in the tree, so
  // nothing remounts once auth resolves.
  const loading = status == "loading"
  return (
    <>
      {status != "unauthenticated" && (
        <div className={loading ? "signed-in-only" : undefined}>
          <ViewElections />
        </div>
      )}
      {status != "authenticated" && (
        <div className={loading ? "signed-out-only" : undefined}>
          <LandingPage />
          <FloatingCreateElectionButton />
        </div>
      )}
    </>
  )
}

const LandingPage = () => {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-10 text-on-surface">
      <section className="space-y-4 text-center">
        <h1 className="text-3xl font-bold">Run Fair Elections with STV</h1>
        <p>
          This tool helps you run elections using{" "}
          <span className="font-semibold">Single Transferable Vote (STV)</span> — a voting method that gives everyone a fair say and leads to more balanced results.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">What is STV?</h2>
        <p>
          With STV, voters <strong>rank candidates</strong> in order of preference.
        </p>
        <blockquote className="bg-surface-container-low border-l-4 border-outline p-3 italic">
          1. Jamie<br />
          2. Alex<br />
          3. Taylor
        </blockquote>
        <p>
          This helps make sure your vote still counts, even if your top choice doesn&apos;t win.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">How it works</h2>
        <ul className="list-disc list-inside space-y-1">
          <li>Voters rank the candidates</li>
          <li>A quota is calculated</li>
          <li>Candidates who reach the quota are elected</li>
          <li>Extra and eliminated votes are transferred</li>
          <li>This repeats until all seats are filled</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Why use it?</h2>
        <ul className="list-disc list-inside space-y-1">
          <li>More fair and representative</li>
          <li>Less wasted votes</li>
          <li>Encourages honest rankings</li>
          <li>Great for groups, teams, and councils</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">How to get started</h2>
        <ol className="list-decimal list-inside space-y-1">
          <li>Create your election</li>
          <li>Add candidates</li>
          <li>Share the voting link</li>
          <li>See the results when voting ends</li>
        </ol>
      </section>

      <div className="text-center pt-4 space-y-2">
        <Link href="/sign-up">
          <TonalButton className="w-full">Create an Account</TonalButton>
        </Link>
        <p>or</p>
        <Link href="/about">
          <TextButton className="w-full">Learn how STV works in detail</TextButton>
        </Link>
      </div>
    </main>
  );
};

const ViewElections = () => {
  return (
    <main className="pb-12">
      <div className="flex items-center px-4 min-h-10">
        <h1 className="flex-1 text-lg">Elections</h1>
        {/* Phones have no drawer, so the archived elections are a trailing icon button here. */}
        <Link
          href="/archived"
          aria-label="Archived elections"
          title="Archived elections"
          className="md:hidden -me-2 size-10 inline-flex items-center justify-center rounded-full text-on-surface-variant
            hover:bg-on-surface/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Archive aria-hidden="true" className="size-6" />
        </Link>
      </div>

      <ElectionsView archived={false} />

      <FloatingCreateElectionButton />
    </main>
  )
}

function FloatingCreateElectionButton() {
  return <div className="md:hidden">
    <Link href="/create-election">
      <FloatingActionButton label={"Create"} icon={<CirclePlus className="size-6" />} />
    </Link>
  </div>;
}
