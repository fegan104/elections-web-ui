"use client"
import { ElectionForm, electionFormFrom } from "@/components/ElectionForm"
import CircularProgress from "@/components/CircularProgress"
import { ErrorMessage } from "@/components/ErrorMessage"
import { Card } from "@/components/Card"
import { TonalButton } from "@/components/Buttons"
import { useCurrentUser, useEditElection, useElection } from "@/data/queries"
import useFirebaseUser from "@/data/useFirebaseUser"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Suspense } from "react"

export default function EditElection() {
  return (
    <Suspense>
      <EditElectionScreen />
    </Suspense>
  )
}

/**
 * Lets an administrator fix an open election. Until someone votes everything can change; after
 * that, only the closing time.
 */
function EditElectionScreen() {
  const { data: election, isPending, error } = useElection()
  const { status } = useFirebaseUser()
  const { data: currentUser, isPending: userPending } = useCurrentUser()
  const router = useRouter()
  const editElectionMutation = useEditElection()

  if (error) return <ErrorMessage>{error.message}</ErrorMessage>
  if (isPending || status === "loading" || (status === "authenticated" && userPending)) return <CircularProgress />

  const isAdmin = currentUser != null && (election.administrators ?? []).includes(currentUser.id)
  const resultsHref = `/view-results?electionId=${election.id}`

  if (!isAdmin || !election.isOpen) {
    return (
      <div className="flex flex-col w-full items-center">
        <Card className="w-full md:w-[512px] space-y-3">
          <p className="text-sm">
            {!isAdmin
              ? "Only the election's administrators can edit it."
              : "This election is closed, so it can't be edited."}
          </p>
          <Link href={resultsHref}><TonalButton className="w-full">View election</TonalButton></Link>
        </Card>
      </div>
    )
  }

  const hasVotes = election.voters.length > 0

  return (
    <ElectionForm
      key={election.id}
      initial={electionFormFrom(election)}
      detailsLocked={hasVotes}
      notice={hasVotes ? (
        <p className="rounded-md bg-secondary-container text-on-secondary-container px-3 py-2 text-sm">
          People have already voted, so only the closing time can change, and voters&apos; names can be hidden.
        </p>
      ) : <></>}
      submitLabel="Save changes"
      isPending={editElectionMutation.isPending}
      error={editElectionMutation.error?.message ?? null}
      onSubmit={(request) => {
        editElectionMutation.mutate({ electionId: election.id, request }, {
          onSuccess: () => router.replace(resultsHref),
        })
      }}
    />
  )
}
