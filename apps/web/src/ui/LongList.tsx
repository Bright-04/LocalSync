import { Fragment, type ReactNode, useState } from 'react';
import { quietButton } from './styles.ts';

const STEP = 100;

/** A folder can hold thousands of files, and drawing them all would freeze a phone. */
export function LongList<T>({
  items,
  children,
}: {
  items: readonly T[];
  children: (item: T, index: number) => ReactNode;
}) {
  const [shown, setShown] = useState(STEP);
  const hidden = items.length - shown;

  return (
    <div className="max-h-72 overflow-y-auto">
      <ul className="divide-y divide-white/5 text-sm">
        {items.slice(0, shown).map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: position is the only identity a file has
          <Fragment key={index}>{children(item, index)}</Fragment>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          className={`${quietButton} mt-2`}
          onClick={() => setShown(shown + STEP)}
        >
          Show more ({hidden} hidden)
        </button>
      )}
    </div>
  );
}
