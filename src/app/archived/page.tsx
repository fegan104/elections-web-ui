'use client'
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import useFirebaseUser from "@/data/useFirebaseUser";
import { ElectionsView } from "@/components/ElectionsView";
import { TonalButton } from "@/components/Buttons";

/** The elections the signed-in user archived. Reached from the drawer on desktop, or the Archived row on phones. */
export default function ArchivedElections() {
  const { status } = useFirebaseUser()
  const loading = status == "loading"

  return (
    <main className="pb-12">
      <div className="flex items-center gap-1 px-4 md:px-4">
        {/* Phones have no drawer, so give them a way back up to the elections list. */}
        <Link
          href="/"
          aria-label="Back to elections"
          className="md:hidden -ms-3 size-10 inline-flex items-center justify-center rounded-full hover:bg-on-surface/10
            focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <h1 className="text-lg">Archived elections</h1>
      </div>

      {/* As on the home page, the sign-in hint picks a variant with CSS while auth restores. */}
      {status != "unauthenticated" && (
        <div className={loading ? "signed-in-only" : undefined}>
          <ElectionsView archived={true} />
        </div>
      )}
      {status != "authenticated" && (
        <div className={`px-4 pt-4 space-y-4 ${loading ? "signed-out-only" : ""}`}>
          <p>Sign in to see your archived elections.</p>
          <Link href="/sign-in"><TonalButton>Sign In</TonalButton></Link>
        </div>
      )}
    </main>
  )
}
