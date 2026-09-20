import { useState } from 'react';
import { canChooseFolder, chooseFolder, chosenFolder, forgetFolder } from '../lib/folder.ts';
import { quietButton } from './styles.ts';

/** Chooses where received files go. Shown only where the browser can do it. */
export function SaveTo() {
  const [name, setName] = useState(chosenFolder()?.name);
  const [error, setError] = useState(false);
  if (!canChooseFolder) return null;

  const choose = async () => {
    setError(false);
    try {
      await chooseFolder();
      setName(chosenFolder()?.name);
    } catch {
      setError(true);
    }
  };

  return (
    <section aria-label="Where to save" className="flex flex-wrap items-center gap-3 text-sm">
      <p className="min-w-0 flex-1 basis-48 text-slate-400">
        New files are saved to{' '}
        <span className="break-words font-medium text-white">
          {name ? `the folder ${name}` : 'your downloads'}
        </span>
        .
      </p>
      {name && (
        <button
          type="button"
          className={quietButton}
          onClick={() => {
            forgetFolder();
            setName(undefined);
          }}
        >
          Use downloads
        </button>
      )}
      <button type="button" className={quietButton} onClick={() => void choose()}>
        {name ? 'Change folder' : 'Choose a folder'}
      </button>
      {error && (
        <p role="alert" className="basis-full text-rose-400">
          The browser did not allow this folder. Choose another one.
        </p>
      )}
    </section>
  );
}
