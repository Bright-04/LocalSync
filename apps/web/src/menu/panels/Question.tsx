import type { ReactNode } from 'react';
import { primaryButton, quietButton } from '../../ui/styles.ts';
import { Panel } from '../Panel.tsx';

interface Props {
  title: string;
  children?: ReactNode;
  /** The first one is the suggestion. */
  answers: readonly (readonly [label: string, onChoose: () => void])[];
  noBack?: boolean;
}

/** One thing in the middle of the screen, with the possible answers below it. */
export function Question({ title, children, answers, noBack = false }: Props) {
  return (
    <Panel title={title} question noBack={noBack}>
      <div role="status">{children}</div>
      {answers.map(([label, onChoose], index) => (
        <button
          key={label}
          type="button"
          className={index === 0 ? primaryButton : quietButton}
          onClick={onChoose}
        >
          {label}
        </button>
      ))}
    </Panel>
  );
}
