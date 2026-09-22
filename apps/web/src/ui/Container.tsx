import { type ReactNode, useId } from 'react';
import { sectionTitle } from './styles.ts';

interface Props {
  title: string;
  /** Buttons beside the title. */
  actions?: ReactNode;
  /** Draws the eye, for something that needs an answer. */
  active?: boolean;
  className?: string;
  children: ReactNode;
}

export function Container({ title, actions, active, className = '', children }: Props) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={`sq sq-card min-w-0 ${active ? 'sq-active' : ''} ${className}`}
    >
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-border px-5 py-1.5">
        <h2 id={id} className={sectionTitle}>
          {title}
        </h2>
        {actions}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}
