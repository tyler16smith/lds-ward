const MAX_EDGE = 2000
const SMALL_ENOUGH = 1.5 * 1024 * 1024
const WEB_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

/** Shrinks a large photo in the form so it fits under the server's upload limit. */
export async function shrinkPhoto(form: FormData, field = 'photo') {
  const file = form.get(field)
  if (!(file instanceof File) || file.size === 0) return
  if (file.size <= SMALL_ENOUGH && WEB_TYPES.includes(file.type)) return

  // If the browser can't read the image, send it as is and let the server explain.
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) return
  const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (blob) form.set(field, blob, 'photo.jpg')
}
