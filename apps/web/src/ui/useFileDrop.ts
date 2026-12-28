import { useEffect, useRef } from 'react';
import { droppedFrom, type Picked } from '../lib/picking.ts';

/** Takes files and folders dropped anywhere on the page. */
export function useFileDrop(onFiles: (files: Picked[]) => void): void {
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });

  useEffect(() => {
    // Without this, a dropped file would replace the page.
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      if (!event.dataTransfer) return;
      void droppedFrom(event.dataTransfer).then((files) => {
        if (files.length > 0) latest.current(files);
      });
    };
    addEventListener('dragover', onDragOver);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('dragover', onDragOver);
      removeEventListener('drop', onDrop);
    };
  }, []);
}
