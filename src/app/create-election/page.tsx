"use client"
import { ElectionForm, emptyElectionForm } from "@/components/ElectionForm"
import { useCreateElection } from "@/data/queries"
import { analyticsEvents } from "@/data/firebaseClient"
import { useRouter } from "next/navigation"

export default function CreateElection() {
  const router = useRouter()
  const createElectionMutation = useCreateElection()

  return (
    <ElectionForm
      initial={emptyElectionForm()}
      title="Create election"
      submitLabel="Create election"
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
