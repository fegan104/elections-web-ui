'use client';
import { useCreateUser } from "@/data/queries";
import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useFirebaseUser from "@/data/useFirebaseUser";
import { TextInput } from "@/components/TextInput";
import { PasswordInput } from "@/components/PasswordInput";
import { TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import { GoogleSignInButton, OrDivider } from "@/components/GoogleSignInButton";
import { ErrorMessage } from "@/components/ErrorMessage";
import { analyticsEvents } from "@/data/firebaseClient";
import { useQueryElectionId } from "@/data/useQueryParams";

export default function CreateAccount() {
  return (
    <Suspense>
      <CreateAccountContent />
    </Suspense>
  )
}

function CreateAccountContent() {
  const { user } = useFirebaseUser()
  const router = useRouter()
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verifiedPassword, setVerifiedPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const electionIdQueryParam = useQueryElectionId()

  const createUserMutation = useCreateUser()
  // Firebase signs the new user in before the API has registered them, so wait for the whole
  // sign-up to succeed (or for an already signed-in visitor) before redirecting.
  const signUpInFlight = createUserMutation.isPending || createUserMutation.isError

  //If a user is already signed in just send them home
  useEffect(() => {
    if (user != null && !signUpInFlight) {
      const electionId = electionIdQueryParam.data
      if (electionId != null) {
        router.replace(`/vote?electionId=${electionId}`)
      } else {
        router.replace("/")
      }
    }
  }, [user, router, electionIdQueryParam, signUpInFlight])

  const handleSignUp = () => {
    // The field is required, but the browser accepts spaces.
    if (displayName.trim() === "") {
      setError("Enter a display name");
      return
    }
    if (password != verifiedPassword) {
      setError("Those passwords don't match");
      return
    }
    setError(null)
    createUserMutation.mutate(
      { displayName: displayName.trim(), email, password },
      {
        onSuccess: () => analyticsEvents.trackSignUp(),
        onError: (err) => setError(err.message),
      }
    )
  }

  return (
    <div className="w-full flex justify-center">
      <Card className="space-y-4 md:w-[512px] sm:w-full">
        <h2>Register a new account</h2>
        <GoogleSignInButton />
        <OrDivider />
        <form action={handleSignUp} className="space-y-4">
          <TextInput
            value={displayName}
            onChange={setDisplayName}
            label="Display Name"
            hint="Shown in elections that list who voted."
            autoComplete="name"
            required
          />
          <TextInput value={email} onChange={(e) => setEmail(e)} label="Email" />
          <PasswordInput value={password} onChange={(e) => setPassword(e)} label="Password" />
          <PasswordInput value={verifiedPassword} onChange={(e) => setVerifiedPassword(e)} label="Confirm Password" />
          <div className="flex w-full justify-end">
            <TonalButton type="submit" disabled={createUserMutation.isPending}>Create Account</TonalButton>
          </div>
        </form>
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </Card>
    </div>
  )
}