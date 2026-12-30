import { type FormEvent, useState } from 'react';
import { loadName, saveName } from '../../lib/device.ts';
import { chooseFolder, forgetFolder } from '../../lib/folder.ts';
import { fieldLabel, primaryButton, problem, quietButton, textInput } from '../../ui/styles.ts';
import { Silver } from '../icons.tsx';
import { Panel } from '../Panel.tsx';
import {
  COLOURS,
  type ColourName,
  changeSettings,
  type Settings,
  shadesOf,
  useSettings,
} from '../settings.ts';
import { TROPHIES, type TrophyId, trophyIds } from '../trophies.ts';

export function DeviceName({ connected, onDone }: { connected: boolean; onDone: () => void }) {
  const [name, setName] = useState(loadName);
  const save = (event: FormEvent) => {
    event.preventDefault();
    saveName(name);
    onDone();
  };
  return (
    <Panel title="Name">
      <form onSubmit={save} className="space-y-3">
        <label className={fieldLabel}>
          This device's name
          <input
            className={`${textInput} mt-2 font-normal`}
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {connected && <p>Connected devices see the new name when you connect again.</p>}
        <button type="submit" className={`${primaryButton} w-full`}>
          Save
        </button>
      </form>
    </Panel>
  );
}

const CHOICES: Settings['colour'][] = ['Month', ...(Object.keys(COLOURS) as ColourName[])];

export function Colour() {
  const { colour } = useSettings();
  return (
    <Panel title="Colour">
      <div role="radiogroup" aria-label="Colour" className="colours">
        {CHOICES.map((choice) => {
          const [top, middle, corner] = shadesOf(choice, false);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a swatch, moved through like buttons
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={choice === colour}
              data-first={choice === colour ? '' : undefined}
              style={{ background: `linear-gradient(150deg, ${top}, ${middle} 60%, ${corner})` }}
              onClick={() => changeSettings({ colour: choice })}
            >
              {choice === 'Month' ? 'Every month' : choice}
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

export function Trophies({ won }: { won: readonly TrophyId[] }) {
  return (
    <Panel title="Trophies">
      <ul className="space-y-3">
        {trophyIds.map((id) => {
          const [name, how] = TROPHIES[id];
          const has = won.includes(id);
          return (
            <li key={id} className="flex items-center gap-4">
              <span className={`text-3xl ${has ? '' : 'opacity-60'}`}>
                <Silver name={has ? 'trophy' : 'lock'} />
              </span>
              <span>
                <span className="block font-medium">{name}</span>
                {how}
                {has && <span className="sr-only">, won</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function SystemUpdate({ onDone }: { onDone: () => void }) {
  return (
    <Panel title="System Update" question>
      <p>You already have the latest version. This is a web page: it always is.</p>
      <p>Updating would have taken 45 minutes.</p>
      <button type="button" className={primaryButton} onClick={onDone}>
        Splendid
      </button>
    </Panel>
  );
}

/** Offered only where the browser can write into a folder. */
export function SaveTo({ folder, onChange }: { folder: string | null; onChange: () => void }) {
  const [error, setError] = useState(false);
  const choose = async () => {
    setError(false);
    try {
      await chooseFolder();
      onChange();
    } catch {
      setError(true);
    }
  };
  return (
    <Panel title="Save files to">
      <p className="break-words">
        New files are saved to {folder ? `the folder ${folder}` : 'your downloads'}.
      </p>
      <button type="button" className={primaryButton} onClick={() => void choose()}>
        {folder ? 'Change folder' : 'Choose a folder'}
      </button>
      {folder && (
        <button
          type="button"
          className={quietButton}
          onClick={() => {
            forgetFolder();
            onChange();
          }}
        >
          Use downloads
        </button>
      )}
      {error && (
        <p role="alert" className={problem}>
          The browser did not allow this folder. Choose another one.
        </p>
      )}
    </Panel>
  );
}
