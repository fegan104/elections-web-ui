"use client"
import { TextButton, TonalButton } from "@/components/Buttons"
import CandidateNameListItem from "@/components/CandidateNameListItem"
import { Card } from "@/components/Card"
import { TextInput } from "@/components/TextInput"
import { ErrorMessage } from "@/components/ErrorMessage"
import { useCreateElection } from "@/data/queries"
import { analyticsEvents } from "@/data/firebaseClient"
import { useRouter } from "next/navigation"
import { KeyboardEvent, useId, useState } from "react"

export default function CreateElection() {
  const [getCandidates, setCandidates] = useState<string[]>([])
  const [getElectionName, setElectionName] = useState<string>("")
  const [rawNumWinners, setRawNumWinners] = useState("1")
  const router = useRouter()
  const createElectionMutation = useCreateElection()

  const numWinners = Number(rawNumWinners)
  const seatsError = seatsErrorFor(rawNumWinners, getCandidates.length)
  const seatsAreValid = seatsError === null && numWinners <= getCandidates.length

  const submitForm = async () => {
    const request = {
      name: getElectionName,
      candidates: getCandidates,
      numWinners,
    }
    createElectionMutation.mutate(request, {
      onSuccess: (election) => {
        analyticsEvents.trackCreateElection()
        // Land on the new election with its voting link ready to share.
        router.replace(`/view-results?electionId=${election.id}&created=1`)
      }
    })
  }

  return (
    <div className="flex flex-col w-full items-center justify-items-center">
      {/* Fixed width so the card doesn't resize as hint/error text changes. */}
      <Card className="w-full md:w-[512px]">
        <form action={submitForm} className="space-y-4">

          <TextInput
            type="text"
            label="Election Details"
            placeholder="Election Name"
            value={getElectionName}
            onChange={it => setElectionName(it)}
          />

          <NameList names={getCandidates} onChanged={setCandidates} />

          <SeatsInput value={rawNumWinners} onChange={setRawNumWinners} error={seatsError} />

          <TonalButton type="submit" className="w-full" disabled={(getElectionName.trim() == "") || (getCandidates.length < 1) || !seatsAreValid || createElectionMutation.isPending}>
            Save
          </TonalButton>

          {createElectionMutation.error ? (
            <ErrorMessage>{createElectionMutation.error.message}</ErrorMessage>
          ) : <></>}
        </form>
      </Card>
    </div>
  )
}

const NameList: React.FC<{
  names: string[],
  onChanged: (value: string[]) => void
}> = ({ names, onChanged }) => {
  const [name, setName] = useState("")

  const handleAddItem = () => {
    if (name.trim() !== "") {
      onChanged([...new Set([...names, name])])
      setName("") // Clear input after adding
    }
  };

  const handleEnterKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      handleAddItem()
    }
  };

  return (
    <div className="flex flex-col w-full">
      <h6 className="text-sm font-medium text-on-surface-variant">Candidates</h6>
      <ul className="list-disc list-inside">
        {names.map((item, index) => (
          <CandidateNameListItem key={index} candidateName={item} onClick={() => { onChanged(names.filter(n => (n != item))) }} />
        ))}
      </ul>

      <div className="flex items-center gap-x-1 flex-1 pt-1">
        <TextInput
          type="text"
          value={name}
          onChange={(e) => setName(e)}
          placeholder="Candidate name"
          className="flex-1"
          onKeyDown={handleEnterKeyDown}
        />
        <TextButton className="ring-0.5" type="button" onClick={handleAddItem}>Add</TextButton>
      </div>
    </div>
  )
}


/**
 * Returns the error to show under the seats field, or null when it's fine.
 * The candidate count is only checked once there are candidates, so filling in
 * seats before adding candidates doesn't show an error the user can't act on
 * yet (Save stays disabled until there are enough candidates either way).
 */
function seatsErrorFor(raw: string, candidateCount: number): string | null {
  const seats = Number(raw)
  if (raw.trim() === "" || !Number.isInteger(seats) || seats < 1) {
    return "Enter a whole number, 1 or more."
  }
  if (candidateCount > 0 && seats > candidateCount) {
    return candidateCount === 1
      ? `There is only 1 candidate. Add more candidates or fill 1 seat.`
      : `There are only ${candidateCount} candidates. Add more candidates or fill ${candidateCount} seats or fewer.`
  }
  return null
}

const SeatsInput: React.FC<{
  value: string,
  onChange: (value: string) => void,
  error: string | null,
}> = ({ value, onChange, error }) => {
  const id = useId()
  const isValid = error === null
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-on-surface-variant">Seats to fill</label>
      {/* No max attribute: it would block the stepper arrows before enough
          candidates are added. The candidate limit is shown as an error instead. */}
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        aria-describedby={`${id}-hint`}
        aria-invalid={!isValid}
        className={`px-4 py-2 rounded border bg-surface text-on-surface focus:outline-none focus:ring-2 focus:border-transparent text-sm w-24 ${isValid ? "border-outline focus:ring-primary" : "border-error focus:ring-error"}`}
      />
      <p id={`${id}-hint`} aria-live="polite" className={`text-xs ${isValid ? "text-on-surface-variant" : "text-error"}`}>
        {error ?? "How many candidates will be elected. This can't be changed once the election is created."}
      </p>
    </div>
  )
}
