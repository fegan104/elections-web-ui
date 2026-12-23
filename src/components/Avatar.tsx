"use client"
import { photoUrl } from "@/data/photos"
import { ElectionCandidate, PhotoId } from "@/data/model/models"
import { UserRound } from "lucide-react"
import { ReactNode, useState } from "react"

/**
 * A round photo, or `fallback` when there is none or it can't be loaded. Decorative unless given
 * an `alt`, since a name is nearly always next to it. `className` sizes it.
 */
export function Avatar({ src, fallback, alt = "", className = "size-10" }: {
  src: string | null
  fallback: ReactNode
  alt?: string
  className?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  if (!src || src === failedSrc) return <>{fallback}</>
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      draggable={false}
      className={`shrink-0 rounded-full object-cover bg-surface-container-high ${className}`}
    />
  )
}

/** A candidate's photo, or the first letter of their name (a figure while they have none). */
export function CandidateAvatar({ name, photoId, className = "size-10" }: {
  name: string
  photoId?: PhotoId | null
  className?: string
}) {
  // Array.from keeps an emoji or accented letter whole.
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? ""
  return (
    <Avatar
      src={photoId ? photoUrl(photoId) : null}
      className={className}
      fallback={
        <span aria-hidden="true" className={`inline-grid shrink-0 place-items-center rounded-full bg-secondary-container font-medium text-on-secondary-container ${className}`}>
          {initial || <UserRound className="size-1/2" />}
        </span>
      }
    />
  )
}

/** Avatars are shown for every candidate once any of them has a photo, and for none otherwise. */
export const anyHasPhoto = (candidates: Pick<ElectionCandidate, "photoId">[]) =>
  candidates.some((candidate) => candidate.photoId)
