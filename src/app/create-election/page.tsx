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

  const numWinners = parseInt(rawNumWinners)
  const seatsAreValid = !isNaN(numWinners) && numWinners >= 1 && numWinners <= Math.max(getCandidates.length, 1)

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
      <Card>
        <form action={submitForm} className="space-y-4">

          <TextInput
            type="text"
            label="Election Details"
            placeholder="Election Name"
            value={getElectionName}
            onChange={it => setElectionName(it)}
          />

          <NameList names={getCandidates} onChanged={setCandidates} />

          <SeatsInput value={rawNumWinners} onChange={setRawNumWinners} max={Math.max(getCandidates.length, 1)} isValid={seatsAreValid} />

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


const SeatsInput: React.FC<{
  value: string,
  onChange: (value: string) => void,
  max: number,
  isValid: boolean,
}> = ({ value, onChange, max, isValid }) => {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-on-surface-variant">Seats to fill</label>
      <input
        id={id}
        type="number"
        min={1}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
        aria-invalid={!isValid}
        className="px-4 py-2 rounded border border-outline bg-surface text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm w-24"
      />
      <p id={`${id}-hint`} className={`text-xs ${isValid ? "text-on-surface-variant" : "text-error"}`}>
        {isValid
          ? "How many candidates will be elected. This can't be changed once the election is created."
          : `Choose between 1 and ${max}, the number of candidates.`}
      </p>
    </div>
  )
}
