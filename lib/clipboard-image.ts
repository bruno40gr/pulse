/** The image types the upload route accepts, in one place for both file picking and pasting. */
export const PASTABLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

type ClipboardItemLike = { kind: string; type: string; getAsFile: () => File | null }

/**
 * The first pasted image, if the clipboard carried one. Screenshots and copied images
 * arrive as files here; pasted text and links do not, so a writer pasting a sentence into
 * another field is unaffected.
 */
export function pastedImage(data: { items?: ArrayLike<ClipboardItemLike> } | null | undefined): File | null {
  if (!data?.items) return null
  for (const item of Array.from(data.items)) {
    if (item.kind !== 'file') continue
    if (!(PASTABLE_IMAGE_TYPES as readonly string[]).includes(item.type)) continue
    const file = item.getAsFile()
    if (file) return file
  }
  return null
}
