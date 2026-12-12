"use client"
import { ElectionForm, electionFormFrom, emptyElectionForm } from "@/components/ElectionForm"
import CircularProgress from "@/components/CircularProgress"
import { ErrorMessage } from "@/components/ErrorMessage"
import { useCreateElection, useElectionById } from "@/data/queries"
import { analyticsEvents } from "@/data/firebaseClient"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense } from "react"

export default function CreateElection() {
  return (
    <Suspense>
      <CreateElectionScreen />
    </Suspense>
  )
}

/** A new election, blank or (with `?from=<electionId>`) starting from a copy of another one. */
function CreateElectionScreen() {
  const duplicateOf = useSearchParams().get("from")
  const source = useElectionById(duplicateOf)
  const router = useRouter()
  const createElectionMutation = useCreateElection()

  if (duplicateOf != null && source.isPending) return <CircularProgress />
  if (duplicateOf != null && source.error) return <ErrorMessage>{source.error.message}</ErrorMessage>

  const initial = source.data ? electionFormFrom(source.data, { keepIds: false }) : emptyElectionForm()

  return (
    <ElectionForm
      // Start over if the election being copied changes.
      key={source.data?.id ?? "new"}
      initial={initial}
      submitLabel="Save"
      isPending={createElectionMutation.isPending}
      error={createElectionMutation.error?.message ?? null}
      onSubmit={(request) => {
        createElectionMutation.mutate(request, {
          onSuccess: (election) => {
            analyticsEvents.trackCreateElection()
            // Land on the new election with its voting link ready to share.
            router.replace(`/view-results?electionId=${election.id}&created=1`)
          }
        })
      }}
    />
  )
}
