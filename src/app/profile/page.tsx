"use client";
import React, { useState, useEffect } from "react";
import { updateProfile, updateEmail, updatePassword } from "firebase/auth";
import useFirebaseUser, { announceUserChange } from "@/data/useFirebaseUser";
import { useSetProfilePhoto } from "@/data/queries";
import { Avatar } from "@/components/Avatar";
import { PhotoPicker } from "@/components/PhotoPicker";
import { UserCircle } from "lucide-react";
import CircularProgress from "@/components/CircularProgress";
import { Card } from "@/components/Card";
import { TextInput } from "@/components/TextInput";
import { TonalButton } from "@/components/Buttons";

const EditProfilePage = () => {
  const { status, user } = useFirebaseUser();
  const setProfilePhoto = useSetProfilePhoto();

  const [displayName, setDisplayName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || "");
      setEmail(user.email || "");
    }
  }, [user]);

  const handleUpdate = async () => {
    if (!user) return;

    setMessage(null);
    // Sign-up requires a name, so it can't be cleared here. Nothing else is saved until it's filled in.
    const name = displayName.trim();
    if (name === "") {
      setNameError("Enter a display name.");
      return;
    }
    try {
      if (name !== user.displayName) {
        await updateProfile(user, { displayName: name });
        announceUserChange();
      }
      if (email !== user.email) {
        await updateEmail(user, email);
      }
      if (password) {
        await updatePassword(user, password);
      }
      setMessage("Profile updated successfully.");
    } catch (error: unknown) {
      if (error instanceof Error) {
        setMessage(`Error: ${error.message}`);
      }
    }
  };

  if (status == 'loading') {
    return <CircularProgress />
  }

  if (status == 'unauthenticated') {
    return (
      <main className="max-w-xl mx-auto px-4 py-12 text-center text-on-surface-variant">
        You must be logged in to edit your profile.
      </main>
    );
  }

  return (
    <main className="max-w-xl mx-auto px-4 py-12 space-y-6 text-on-surface">
      <Card className="space-y-6">

        <h1 className="text-2xl font-bold text-center">Edit Profile</h1>

        {message && (
          <div className="bg-primary-container border border-primary/30 text-on-primary-container px-4 py-2 rounded">
            {message}
          </div>
        )}

        {/* Saved as soon as it's picked, unlike the fields below. */}
        <PhotoPicker
          avatar={
            <Avatar
              src={user.photoURL}
              alt="Your profile photo"
              className="size-20"
              fallback={<UserCircle strokeWidth={1.25} aria-hidden="true" className="size-20 text-on-surface-variant" />}
            />
          }
          hasPhoto={Boolean(user.photoURL)}
          onPick={(photo) => setProfilePhoto.mutateAsync(photo)}
          onRemove={() => setProfilePhoto.mutateAsync(null)}
        />

        <TextInput
          value={displayName}
          onChange={(name) => {
            setDisplayName(name);
            setNameError(null);
          }}
          label="Display Name"
          hint="Shown in elections that list who voted."
          error={nameError}
          autoComplete="name"
          required
        />

        <TextInput
          type="email"
          value={email}
          onChange={setEmail}
          label="Email"
        />

        <TextInput
          type="password"
          value={password}
          placeholder="Leave blank to keep current password"
          onChange={(e) => setPassword(e)}
          label="New Password"
        />

        <TonalButton onClick={handleUpdate}>
          Save Changes
        </TonalButton>
      </Card>
    </main>
  );
};

export default EditProfilePage;
