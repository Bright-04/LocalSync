/** Types that a phone's photo library takes. Received files carry no type. */
const TYPES: Record<string, string> = {
  avif: 'image/avif',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  png: 'image/png',
  webm: 'video/webm',
  webp: 'image/webp',
};

export function mediaType(name: string): string | undefined {
  return TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()];
}

/** A page cannot write to Photos itself. Only the phone's share sheet can. */
export const canSharePhotos =
  matchMedia('(pointer: coarse)').matches &&
  (navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] }) ?? false);

/** Must follow a click closely. Throws an error that can be shown. */
export async function sharePhotos(files: File[]): Promise<void> {
  if (!navigator.canShare({ files })) throw new Error('This browser cannot share these files.');
  try {
    await navigator.share({ files });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    throw new Error('The phone refused these files. Try fewer at once, or save them one by one.');
  }
}
