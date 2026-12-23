import { PhotoId } from "@/data/model/models"

const PHOTOS_URL = process.env.NEXT_PUBLIC_PHOTOS_URL

/** Where an uploaded photo is loaded from: straight from the storage bucket, not through the API. */
export function photoUrl(id: PhotoId): string {
  return `${PHOTOS_URL}${id}.jpg`
}

/** The width and height photos are sent at. The API stores them smaller still. */
const UPLOAD_SIDE = 512

/**
 * Crops a picked image to the square in its middle and shrinks it, so a phone photo of several
 * megabytes uploads as a few dozen kilobytes. Works for any format the browser can show, and drops
 * the photo's location and other metadata before it leaves the device.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const crop = Math.min(image.naturalWidth, image.naturalHeight)
    const side = Math.min(crop, UPLOAD_SIDE)
    const canvas = document.createElement("canvas")
    canvas.width = side
    canvas.height = side
    const context = canvas.getContext("2d")!
    // JPEGs have no transparency, and clear areas would otherwise turn black.
    context.fillStyle = "white"
    context.fillRect(0, 0, side, side)
    context.imageSmoothingQuality = "high"
    context.drawImage(image, (image.naturalWidth - crop) / 2, (image.naturalHeight - crop) / 2, crop, crop, 0, 0, side, side)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9))
    if (!blob) throw new Error("The canvas gave no image.")
    return blob
  } catch {
    throw new Error("That file isn't a photo we can read. Try a JPEG or PNG.")
  } finally {
    URL.revokeObjectURL(url)
  }
}
