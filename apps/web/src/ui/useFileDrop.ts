import { useEffect, useRef, useState } from 'react';
import { droppedFrom, type Picked } from '../lib/picking.ts';

/** Takes files and folders dropped anywhere on the page. Returns whether some are above it. */
export function useFileDrop(onFiles: (files: Picked[], target: Element | null) => void): boolean {
  const latest = useRef(onFiles);
  const [over, setOver] = useState(false);
  useEffect(() => {
    latest.current = onFiles;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(timer);
      setOver(false);
    };
    const onDragOver = (event: DragEvent) => {
      // Without this, a dropped file would replace the page.
      event.preventDefault();
      if (!event.dataTransfer?.types.includes('Files')) return;
      setOver(true);
      // The browser repeats this event for as long as something is above the page.
      clearTimeout(timer);
      timer = setTimeout(end, 400);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      end();
      if (!event.dataTransfer) return;
      const target = event.target instanceof Element ? event.target : null;
      void droppedFrom(event.dataTransfer).then((files) => {
        if (files.length > 0) latest.current(files, target);
      });
    };
    addEventListener('dragover', onDragOver);
    addEventListener('drop', onDrop);
    return () => {
      clearTimeout(timer);
      removeEventListener('dragover', onDragOver);
      removeEventListener('drop', onDrop);
    };
  }, []);
  return over;
}
