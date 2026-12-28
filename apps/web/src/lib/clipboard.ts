import { type Picked, pickedFrom } from './picking.ts';

export type Clip = { text: string } | { files: Picked[] };

/** Files win over text: copying a file also puts its name on the clipboard. */
export function clipFrom(data: DataTransfer | null): Clip | null {
  if (!data) return null;
  if (data.files.length > 0) return { files: pickedFrom(data.files) };
  const text = data.getData('text/plain');
  return text ? { text } : null;
}

/** For the Paste button, which phones need because they have no Ctrl+V. */
export async function readClipboard(): Promise<Clip | null> {
  if (navigator.clipboard.read) {
    for (const item of await navigator.clipboard.read()) {
      const image = item.types.find((type) => type.startsWith('image/'));
      if (image) {
        const blob = await item.getType(image);
        const extension = image.slice('image/'.length).replace(/\W.*/, '');
        const file = new File([blob], `pasted.${extension}`, { type: image });
        return { files: pickedFrom([file]) };
      }
      if (item.types.includes('text/plain')) {
        return { text: await (await item.getType('text/plain')).text() };
      }
    }
    return null;
  }
  const text = await navigator.clipboard.readText();
  return text ? { text } : null;
}
